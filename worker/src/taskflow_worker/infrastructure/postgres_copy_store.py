from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

import asyncpg
from asyncpg import Connection

from taskflow_worker.application.copy_store import CopyStoreUnavailableError, CopyTransaction
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy
from taskflow_worker.infrastructure.settings import DatabaseSettings

_CONNECT_SECONDS = 3
# Un poco más que los 5 segundos del servidor (roles.sql): solo se llega aquí si la red se quedó muda.
_QUERY_SECONDS = 7

# Las clases de error en las que PostgreSQL rechaza el contenido: dato inválido y restricción incumplida.
_CONTENT_REJECTED = ("22", "23")


class PostgresCopyStore:
    """Una sola conexión y sin pool, porque hay un mensaje a la vez. Se abre al primer uso y cada vez que se pierde."""

    def __init__(self, settings: DatabaseSettings) -> None:
        self._settings = settings
        self._connection: Connection | None = None

    async def check(self) -> None:
        """Comprueba de una vez la conexión, las migraciones y el permiso de lectura."""
        async with self._session() as connection:
            await connection.execute("SELECT 1 FROM owners LIMIT 1")

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[CopyTransaction]:
        async with self._session() as connection:
            transaction = connection.transaction()
            await transaction.start()
            yield PostgresCopyTransaction(connection)
            await transaction.commit()

    def close(self) -> None:
        if self._connection is not None:
            self._connection.terminate()
            self._connection = None

    @asynccontextmanager
    async def _session(self) -> AsyncIterator[Connection]:
        try:
            if self._connection is None or self._connection.is_closed():
                self._connection = await _connect(self._settings)
            yield self._connection
        except BaseException as error:
            # Cerrar la conexión deshace la transacción, y no depende de una red que quizá ya no contesta.
            self.close()
            if is_unavailable(error):
                raise CopyStoreUnavailableError from error
            raise


async def _connect(settings: DatabaseSettings) -> Connection:
    key = settings.password.get_secret_value()
    return await asyncpg.connect(
        host=settings.host,
        port=settings.port,
        database=settings.name,
        user=settings.user,
        password=key,
        timeout=_CONNECT_SECONDS,
        command_timeout=_QUERY_SECONDS,
        server_settings={"application_name": "taskflow-worker"},
    )


def is_unavailable(error: BaseException) -> bool:
    """
    Todo fallo de PostgreSQL que no sea un rechazo del contenido. Un permiso o una tabla que faltan también cuentan: no
    son culpa del mensaje, y mandarlo a la cola de muertos perdería eventos buenos.
    """
    match error:
        case asyncpg.PostgresError():
            return not (error.sqlstate or "").startswith(_CONTENT_REJECTED)
        case asyncpg.InterfaceError():
            # También es ValueError cuando asyncpg rechaza por su cuenta un valor que no cabe en la columna.
            return not isinstance(error, ValueError)
        case _:
            return isinstance(error, OSError)


class PostgresCopyTransaction:
    def __init__(self, connection: Connection) -> None:
        self._connection = connection

    async def lock_owner(self, owner_id: UUID) -> OwnerCopy:
        # Con dos workers en el primer evento de alguien, el segundo espera en el INSERT a que termine el primero.
        # El SELECT va aparte porque así lee lo que ese dejó guardado.
        await self._connection.execute(
            "INSERT INTO owners (id, updated_at) VALUES ($1, now()) ON CONFLICT (id) DO NOTHING", owner_id
        )
        [row] = await self._connection.fetch(
            """
            SELECT last_sequence, is_copy_complete, snapshot_first_sequence
            FROM owners WHERE id = $1 FOR NO KEY UPDATE
            """,
            owner_id,
        )
        return OwnerCopy(owner_id, row["last_sequence"], row["is_copy_complete"], row["snapshot_first_sequence"])

    async def save_owner(self, owner: OwnerCopy) -> None:
        await self._connection.execute(
            """
            UPDATE owners
            SET last_sequence = $2, is_copy_complete = $3, snapshot_first_sequence = $4, updated_at = now()
            WHERE id = $1
            """,
            owner.owner_id,
            owner.last_sequence,
            owner.is_complete,
            owner.snapshot_first_sequence,
        )

    async def save_task(self, owner_id: UUID, task: TaskCopy) -> None:
        await self._connection.execute(
            """
            INSERT INTO task_copies (owner_id, task_id, title, status, created_at, completed_at)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (owner_id, task_id) DO UPDATE
            SET title = EXCLUDED.title,
                status = EXCLUDED.status,
                created_at = EXCLUDED.created_at,
                completed_at = EXCLUDED.completed_at
            """,
            owner_id,
            task.task_id,
            task.title,
            task.status,
            task.created_at,
            task.completed_at,
        )

    async def delete_task(self, owner_id: UUID, task_id: UUID) -> None:
        await self._connection.execute(
            "DELETE FROM task_copies WHERE owner_id = $1 AND task_id = $2", owner_id, task_id
        )

    async def delete_all_tasks(self, owner_id: UUID) -> None:
        await self._connection.execute("DELETE FROM task_copies WHERE owner_id = $1", owner_id)
