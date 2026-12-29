import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from uuid import UUID, uuid7

from asyncpg import Connection

from support.containers import Services
from support.events import a_task, task_event
from support.network_link import NetworkLink
from support.queues import Queues
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.postgres_copy_store import PostgresCopyStore
from taskflow_worker.infrastructure.settings import DatabaseSettings, RabbitMqSettings
from taskflow_worker.infrastructure.subscription import subscribe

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

    @asynccontextmanager
    async def worker(
        self, name: str = "worker", database: DatabaseSettings | None = None
    ) -> AsyncIterator[RunningWorker]:
        """Llega a la base por el camino que se puede cortar, salvo que la prueba le dé otro."""
        store = PostgresCopyStore(database or self.worker_database)
        heartbeat = self.folder / name
        consumer = EventConsumer(partial(subscribe, self.worker_rabbitmq), store, Heartbeat(heartbeat))
        worker = RunningWorker(consumer, heartbeat, asyncio.create_task(consumer.run()))
        try:
            yield worker
            await worker.stop()
        finally:
            # Si la prueba falló, el worker sigue en marcha: que no quede nadie tomando mensajes de la siguiente.
            worker.task.cancel()
            await asyncio.wait({worker.task})
            store.close()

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
