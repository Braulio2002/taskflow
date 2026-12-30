import asyncio
from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import override
from uuid import UUID

import pytest

from support.in_memory_copy_store import InMemoryCopyStore
from support.in_memory_worker import InMemoryWorker
from support.recorded_answers import RecordedAnswers
from support.scripted_queue import ScriptedQueue
from support.system import eventually
from taskflow_worker.domain.task_copy import TaskCopy
from taskflow_worker.infrastructure import backoff
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.event_handler import EventHandler
from taskflow_worker.infrastructure.heartbeat import Heartbeat

IMPOSSIBLE_TITLE = "Imposible de guardar"


class ScriptedDatabase(InMemoryCopyStore):
    """Falla con lo que le diga la prueba, y puede dejar una comprobación a medias."""

    def __init__(self) -> None:
        super().__init__()
        self.failure: Exception | None = None
        self.uses = 0
        self.transactions = 0
        self.is_checking = False
        self.lets_checks_end = asyncio.Event()
        self.lets_checks_end.set()

    async def check(self) -> None:
        self.is_checking = True
        await self.lets_checks_end.wait()
        self.is_checking = False
        self._answer()

    @asynccontextmanager
    @override
    async def transaction(self) -> AsyncIterator[InMemoryCopyStore]:
        self._answer()
        self.transactions += 1
        yield self

    @override
    async def save_tasks(self, owner_id: UUID, tasks: Sequence[TaskCopy]) -> None:
        if any(task.title == IMPOSSIBLE_TITLE for task in tasks):
            raise ValueError(IMPOSSIBLE_TITLE)
        await super().save_tasks(owner_id, tasks)

    def _answer(self) -> None:
        self.uses += 1
        if self.failure is not None:
            raise self.failure


@dataclass(slots=True)
class ScriptedClock:
    now: float = 0

    def __call__(self) -> float:
        return self.now


@dataclass(frozen=True, slots=True)
class ScriptedWorker:
    queue: ScriptedQueue
    database: ScriptedDatabase
    answers: RecordedAnswers
    consumer: EventConsumer
    heartbeat: Path
    clock: ScriptedClock

    @asynccontextmanager
    async def running(self) -> AsyncIterator[None]:
        """Al salir tiene que parar solo y enseguida, sin agotar ninguna de sus esperas."""
        async with asyncio.timeout(20), asyncio.TaskGroup() as tasks:
            tasks.create_task(self.consumer.run())
            yield
            self.consumer.stop()

    async def is_open(self, times: int = 1) -> None:
        await becomes_true(lambda: self.queue.times_opened >= times)

    async def is_in_the_middle_of_a_check(self) -> None:
        self.database.lets_checks_end.clear()
        await becomes_true(lambda: self.database.is_checking)

    async def fails_several_times(self) -> None:
        enough = self.database.uses + 4
        await becomes_true(lambda: self.database.uses >= enough)

    async def answers_are(self, *expected: str) -> None:
        await becomes_true(lambda: self.queue.answers == list(expected))


async def becomes_true(condition: Callable[[], bool]) -> None:
    async def matches() -> bool:
        return condition()

    await eventually(matches)


def scripted_worker(heartbeat: Path) -> ScriptedWorker:
    queue, database, clock = ScriptedQueue(), ScriptedDatabase(), ScriptedClock()
    inside = InMemoryWorker(store=database)
    handler = EventHandler(database, inside.apply_event)
    consumer = EventConsumer(queue.subscribe, handler, Heartbeat(heartbeat), clock)
    return ScriptedWorker(queue, database, inside.answers, consumer, heartbeat, clock)


def wait_between_attempts(monkeypatch: pytest.MonkeyPatch, seconds: float) -> None:
    monkeypatch.setattr(backoff, "_FIRST_DELAY_SECONDS", seconds)
    monkeypatch.setattr(backoff, "_MAX_DELAY_SECONDS", seconds)
