import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid7

from asyncpg import Connection

from support.answers import CONTRACT
from support.containers import Services, connect
from support.events import CREATED_AT, Json, a_task, task_event
from support.network_link import NetworkLink
from support.queues import Queues
from taskflow_worker.__main__ import assemble
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.settings import DatabaseSettings, RabbitMqSettings, ReportSettings

_PATIENCE_SECONDS = 30


async def eventually(condition: Callable[[], Awaitable[bool]]) -> None:
    """Espera a que algo se cumpla, sin suponer cuánto tarda."""
    async with asyncio.timeout(_PATIENCE_SECONDS):
        while not await condition():  # noqa: ASYNC110 lo esperado pasa en otro proceso, que no puede avisar
            await asyncio.sleep(0.02)


@dataclass(frozen=True, slots=True)
class Copy:
    """La copia de una persona, leída de la base."""

    owner: OwnerCopy | None
    titles: list[str]


@dataclass(frozen=True, slots=True)
class RunningWorker:
    consumer: EventConsumer
    heartbeat: Path
    task: asyncio.Task[None]

    async def stop(self) -> None:
        self.consumer.stop()
        stopped, _ = await asyncio.wait({self.task}, timeout=_PATIENCE_SECONDS)
        assert stopped, "the worker did not stop"
        if not self.task.cancelled():
            self.task.result()

    async def starts_consuming(self) -> None:
        self.heartbeat.unlink(missing_ok=True)

        async def has_a_heartbeat() -> bool:
            assert not self.task.done(), "the worker died"
            return self.heartbeat.exists()

        await eventually(has_a_heartbeat)


@dataclass(frozen=True, slots=True)
class System:
    """La base y la cola de verdad. Los workers llegan a ellas por un camino que cada prueba puede cortar."""

    services: Services
    queues: Queues
    database: Connection
    database_link: NetworkLink
    rabbitmq_link: NetworkLink
    folder: Path

    @property
    def worker_database(self) -> DatabaseSettings:
        return self.services.database_for("worker").model_copy(
            update={"host": "127.0.0.1", "port": self.database_link.port}
        )

    @property
    def worker_rabbitmq(self) -> RabbitMqSettings:
        return self.services.rabbitmq_for("worker").model_copy(
            update={"host": "127.0.0.1", "port": self.rabbitmq_link.port}
        )

    @property
    def reports(self) -> Path:
        return self.folder / "reports"

    @property
    def report_settings(self) -> ReportSettings:
        return ReportSettings.model_construct(directory=str(self.reports))

    @asynccontextmanager
    async def worker(
        self, name: str = "worker", database: DatabaseSettings | None = None
    ) -> AsyncIterator[RunningWorker]:
        """Llega a la base por el camino que se puede cortar, salvo que la prueba le dé otro."""
        heartbeat, database = self.folder / name, database or self.worker_database
        async with assemble(database, self.worker_rabbitmq, self.report_settings, Heartbeat(heartbeat)) as consumer:
            worker = RunningWorker(consumer, heartbeat, asyncio.create_task(consumer.run()))
            try:
                yield worker
                await worker.stop()
            finally:
                # Si la prueba falló, el worker sigue en marcha: que no quede nadie tomando mensajes de la siguiente.
                worker.task.cancel()
                await asyncio.wait({worker.task})

    async def copy_of(self, owner_id: UUID) -> Copy:
        owners = await self.database.fetch(
            "SELECT id, last_sequence, is_copy_complete, snapshot_first_sequence FROM owners WHERE id = $1", owner_id
        )
        tasks = await self.tasks_of(owner_id)
        return Copy(next((OwnerCopy(*row) for row in owners), None), [task.title for task in tasks])

    async def tasks_of(self, owner_id: UUID) -> list[TaskCopy]:
        rows = await self.database.fetch(
            """
            SELECT task_id, title, status, created_at, completed_at
            FROM task_copies WHERE owner_id = $1 ORDER BY title
            """,
            owner_id,
        )
        return [
            TaskCopy(row["task_id"], row["title"], TaskStatus(row["status"]), row["created_at"], row["completed_at"])
            for row in rows
        ]

    async def next_answer(self) -> Json:
        """Lo siguiente que recibiría la API, que siempre tiene que cumplir el contrato."""
        found: list[Json] = []

        async def has_arrived() -> bool:
            found.extend(await self.queues.take_answer())
            return found != []

        await eventually(has_arrived)
        CONTRACT.validate(found[0])
        return found[0]

    async def reports_of(self, owner_id: UUID) -> list[UUID]:
        rows = await self.database.fetch("SELECT report_id FROM report_files WHERE owner_id = $1", owner_id)
        return [row["report_id"] for row in rows]

    async def reaches(self, owner_id: UUID, sequence: int) -> None:
        async def has_arrived() -> bool:
            owner = (await self.copy_of(owner_id)).owner
            return owner is not None and owner.last_sequence >= sequence

        await eventually(has_arrived)

    async def someone_with_a_task(self) -> UUID:
        """Alguien que ya está en la copia, con la tarea "A": su fila se puede bloquear."""
        owner_id = uuid7()
        await self.queues.publish(task_event(owner_id, 1, a_task("A")))
        await self.reaches(owner_id, 1)
        return owner_id

    @asynccontextmanager
    async def holding(self, owner_id: UUID) -> AsyncIterator[None]:
        """Bloquea la fila de una persona: el worker que tome un evento suyo se queda con el mensaje en la mano."""
        async with self.database.transaction():
            await self.database.execute("SELECT 1 FROM owners WHERE id = $1 FOR UPDATE", owner_id)
            yield

    @asynccontextmanager
    async def holding_everyone(self) -> AsyncIterator[None]:
        """Bloquea la tabla entera, también para leer: el worker se queda a mitad de su comprobación en reposo."""
        async with self.database.transaction():
            await self.database.execute("LOCK TABLE owners IN ACCESS EXCLUSIVE MODE")
            yield

    @asynccontextmanager
    async def holding_the_number(self) -> AsyncIterator[None]:
        """El worker hace todo lo de un evento y se queda esperando al guardar el número, que es lo último."""
        migrations = await connect(self.services.database_for("migrations"))
        await migrations.execute(
            """
            CREATE FUNCTION wait_for_the_test() RETURNS trigger LANGUAGE plpgsql
            AS 'BEGIN PERFORM pg_advisory_xact_lock(1); RETURN NEW; END';
            CREATE TRIGGER wait_for_the_test BEFORE UPDATE ON owners
            FOR EACH ROW EXECUTE FUNCTION wait_for_the_test();
            """
        )
        try:
            async with self.database.transaction():
                await self.database.execute("SELECT pg_advisory_xact_lock(1)")
                yield
        finally:
            await migrations.execute("DROP FUNCTION wait_for_the_test CASCADE")
            await migrations.close()

    @asynccontextmanager
    async def without_permission(self, permission: str, table: str) -> AsyncIterator[None]:
        """Le quita al worker un permiso sobre una tabla: la base contesta, pero rechaza lo que lo necesite."""
        migrations = await connect(self.services.database_for("migrations"))
        await migrations.execute(f"REVOKE {permission} ON {table} FROM taskflow_worker")
        try:
            yield
        finally:
            await migrations.execute(f"GRANT {permission} ON {table} TO taskflow_worker")
            await migrations.close()

    async def add_tasks(self, owner_id: UUID, count: int) -> None:
        """Directo a la copia: la prueba necesita muchas tareas, no los eventos que las trajeron."""
        rows = [
            (owner_id, uuid7(), f"Tarea {number} 🧾", "completed", CREATED_AT, CREATED_AT + timedelta(seconds=number))
            for number in range(count)
        ]
        columns = ["owner_id", "task_id", "title", "status", "created_at", "completed_at"]
        await self.database.copy_records_to_table("task_copies", records=rows, columns=columns)

    async def is_blocked(self, transactions: int = 1) -> None:
        """Lo que bloqueó la prueba ya tiene a esas transacciones esperando."""

        async def are_waiting() -> bool:
            waiting = await self.database.fetchval("SELECT count(DISTINCT pid) FROM pg_locks WHERE NOT granted")
            return int(waiting) >= transactions

        await eventually(are_waiting)

    async def has_waiting_events(self, count: int) -> None:
        async def matches() -> bool:
            return await self.queues.count("worker.events") == count

        await eventually(matches)

    async def has_dead_letters(self, count: int = 1) -> None:
        async def have_arrived() -> bool:
            return await self.queues.count("worker.events.dead") == count

        await eventually(have_arrived)
