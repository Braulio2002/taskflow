import asyncio
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import override
from uuid import uuid7

import pytest

from support.events import a_task, an_owner, request_event, task_event
from support.in_memory_copy_store import InMemoryCopyStore
from support.in_memory_worker import InMemoryWorker
from support.logs import is_reported, reports
from support.recorded_answers import RecordedAnswers
from support.reports import CALCULATED_AT
from support.scripted_queue import ScriptedQueue
from support.system import eventually
from taskflow_worker.application.answers import AnswersUnavailableError
from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.infrastructure import backoff, event_consumer
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.event_handler import EventHandler
from taskflow_worker.infrastructure.heartbeat import Heartbeat

NO_DATABASE = "the database is not available"
NOT_CONFIRMED = "RabbitMQ did not confirm an answer"
NOT_APPLIED = "could not apply the event: it will be tried again"
OWNER = uuid7()
EVENT = task_event(OWNER, 1, a_task())


class ScriptedDatabase(InMemoryCopyStore):
    """Falla con lo que le diga la prueba, y puede dejar una comprobación a medias."""

    def __init__(self) -> None:
        super().__init__()
        self.failure: Exception | None = None
        self.uses = 0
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
        yield self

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


@pytest.fixture
async def worker(tmp_path: Path) -> ScriptedWorker:
    queue, database, heartbeat, clock = ScriptedQueue(), ScriptedDatabase(), tmp_path / "heartbeat", ScriptedClock()
    inside = InMemoryWorker(store=database)
    handler = EventHandler(database, inside.apply_event)
    consumer = EventConsumer(queue.subscribe, handler, Heartbeat(heartbeat), clock)
    return ScriptedWorker(queue, database, inside.answers, consumer, heartbeat, clock)


def wait_between_attempts(monkeypatch: pytest.MonkeyPatch, seconds: float) -> None:
    monkeypatch.setattr(backoff, "_FIRST_DELAY_SECONDS", seconds)
    monkeypatch.setattr(backoff, "_MAX_DELAY_SECONDS", seconds)


async def test_an_outage_that_goes_on_is_reported_again_as_an_error(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        await is_reported(caplog, NO_DATABASE, times=25)

    levels = [
        [report["levelname"] for report in reports(caplog, message)][:25] for message in (NO_DATABASE, NOT_APPLIED)
    ]
    assert levels == [["WARNING", *["DEBUG"] * 11, "ERROR", *["DEBUG"] * 11, "ERROR"]] * 2


async def test_fr_12_an_event_stays_in_hand_until_the_database_comes_back(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        await worker.fails_several_times()
        answers_during_the_outage = worker.queue.answers.copy()
        worker.database.failure = None
        await worker.answers_are("ack")

    assert answers_during_the_outage == []


async def test_fr_12_an_event_that_arrives_during_a_failing_check_also_stays_in_hand(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    wait_between_attempts(monkeypatch, 0)
    monkeypatch.setattr(event_consumer, "_IDLE_SECONDS", 0)
    async with worker.running():
        await worker.is_open()
        await worker.is_in_the_middle_of_a_check()
        await worker.queue.deliver(EVENT)
        worker.database.failure = CopyStoreUnavailableError()
        worker.database.lets_checks_end.set()
        await worker.fails_several_times()
        answers_during_the_outage = worker.queue.answers.copy()
        worker.database.failure = None
        await worker.answers_are("ack")

    assert answers_during_the_outage == []


async def test_a_worker_without_a_database_does_not_beat(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        await worker.fails_several_times()
        worker.heartbeat.unlink(missing_ok=True)
        await worker.fails_several_times()
        was_beating = worker.heartbeat.exists()

    assert not was_beating


async def test_a_worker_gives_up_its_turn_and_then_its_message_after_ten_minutes_without_progress(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.clock.now += 3600
        await worker.queue.deliver(EVENT)
        await worker.answers_are("ack")
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        worker.clock.now += 599
        await worker.fails_several_times()
        answers_before_ten_minutes = worker.queue.answers.copy()
        worker.clock.now += 1
        await worker.answers_are("ack", "cancel", "nack")

    assert answers_before_ten_minutes == ["ack"]


async def test_a_stop_during_an_outage_leaves_the_message_without_an_answer(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    wait_between_attempts(monkeypatch, 60)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        await is_reported(caplog, NO_DATABASE)

    assert worker.queue.answers == []


async def test_a_worker_that_loses_rabbitmq_during_an_outage_lets_the_message_go(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(EVENT)
        await worker.fails_several_times()
        worker.queue.lose_the_connection()
        worker.database.failure = None
        await worker.is_open(times=2)

    # Ya no es suyo: RabbitMQ se lo entrega de nuevo a quien tenga el turno.
    assert (worker.queue.answers, worker.database.owners) == ([], {})


async def test_a_stop_during_the_first_check_does_not_open_the_queue(worker: ScriptedWorker) -> None:
    worker.database.lets_checks_end.clear()
    async with worker.running():
        await worker.is_in_the_middle_of_a_check()
        worker.consumer.stop()
        worker.database.lets_checks_end.set()

    assert worker.queue.times_opened == 0


async def test_an_event_that_arrives_during_a_check_is_finished_before_stopping(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(event_consumer, "_IDLE_SECONDS", 0)
    async with worker.running():
        await worker.is_open()
        await worker.is_in_the_middle_of_a_check()
        await worker.queue.deliver(EVENT)
        worker.consumer.stop()
        worker.database.lets_checks_end.set()

    assert (worker.queue.answers, worker.database.owners) == (["cancel", "ack"], {OWNER: an_owner(OWNER, 1)})


async def test_an_event_that_failed_waits_before_going_back_to_the_queue(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(event_consumer, "_PAUSE_BEFORE_RETRY_SECONDS", 60)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = ValueError()
        await worker.queue.deliver(EVENT)
        await is_reported(caplog, "could not process the event")
        answers_during_the_pause = worker.queue.answers.copy()

    assert answers_during_the_pause == []


async def test_a_request_stays_in_hand_until_its_answer_is_confirmed(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    wait_between_attempts(monkeypatch, 0)
    worker.answers.failure = AnswersUnavailableError()
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(request_event(OWNER, 1, uuid7()))
        await is_reported(caplog, NOT_CONFIRMED, times=4)
        answers_during_the_outage = worker.queue.answers.copy()
        worker.answers.failure = None
        await worker.answers_are("ack")

    assert (answers_during_the_outage, len(worker.answers.sent)) == ([], 1)


async def test_a_request_without_a_confirmed_answer_is_given_back_after_ten_minutes(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    wait_between_attempts(monkeypatch, 0)
    worker.answers.failure = AnswersUnavailableError()
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(request_event(OWNER, 1, uuid7()))
        await is_reported(caplog, NOT_CONFIRMED)
        worker.clock.now += 600
        await worker.answers_are("cancel", "nack")

    assert worker.database.owners[OWNER].last_sequence == 0


async def test_fr_15_an_expired_request_is_named_and_leaves_the_queue(
    worker: ScriptedWorker, caplog: pytest.LogCaptureFixture
) -> None:
    expired = request_event(OWNER, 1, uuid7(), expires_at=CALCULATED_AT)
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(expired)
        await worker.answers_are("ack")

    [report] = reports(caplog, "the request had expired: this attempt generated nothing")
    assert (str(report["eventId"]), worker.answers.sent) == (expired["id"], [])
