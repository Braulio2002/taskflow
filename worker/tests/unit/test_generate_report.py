from datetime import timedelta
from uuid import UUID, uuid7

import pytest

from support.events import a_completed_task, a_task, an_event, an_owner
from support.in_memory_worker import InMemoryWorker
from support.reports import CALCULATED_AT, REPORT, a_report, a_request
from taskflow_worker.application.answers import (
    AnswersUnavailableError,
    ReportFailed,
    ReportGenerated,
    SnapshotRequested,
)
from taskflow_worker.application.apply_event import Applied
from taskflow_worker.application.generate_report import RequestExpired
from taskflow_worker.application.report_files import ReportFilesUnavailableError
from taskflow_worker.domain.event import Event, TaskSaved
from taskflow_worker.domain.owner_copy import Outcome, OwnerCopy
from taskflow_worker.infrastructure.csv_format import CsvFormat

OWNER = uuid7()


@pytest.fixture
async def worker() -> InMemoryWorker:
    """La persona tiene una tarea completada y una pendiente."""
    worker = InMemoryWorker()
    for sequence, task in enumerate([a_completed_task(timedelta(hours=26)), a_task()], start=1):
        await worker.apply_event(an_event(OWNER, sequence, TaskSaved(task)))
    return worker


def request(sequence: int = 3) -> Event:
    return an_event(OWNER, sequence, a_request())


def last_sequence(worker: InMemoryWorker) -> int:
    return worker.store.owners[OWNER].last_sequence


async def test_fr_14_a_request_is_answered_with_the_figures_of_the_copy(worker: InMemoryWorker) -> None:
    report = a_report(*await worker.store.tasks_of(OWNER))
    asked = request()

    applied = await worker.apply_event(asked)

    answer = ReportGenerated(REPORT, CALCULATED_AT, report.figures)
    assert (applied, worker.answers.sent) == (Applied(Outcome.APPLIED, answer), [(asked, answer)])


async def test_fr_17_the_files_have_the_tasks_in_the_time_zone_of_the_request(worker: InMemoryWorker) -> None:
    await worker.apply_event(request())

    expected = CsvFormat().render(a_report(*await worker.store.tasks_of(OWNER)))
    assert worker.files.contents[f"{REPORT}.csv"] == expected


async def test_the_answer_goes_after_the_files_and_before_the_number(worker: InMemoryWorker) -> None:
    seen: list[tuple[list[str], int]] = []
    worker.answers.before_sending = lambda: seen.append((list(worker.files.contents), last_sequence(worker)))

    await worker.apply_event(request())

    assert (seen, last_sequence(worker)) == ([([f"{REPORT}.csv", f"{REPORT}.json"], 2)], 3)


async def test_a_repeated_request_is_not_answered_again(worker: InMemoryWorker) -> None:
    asked = request()
    await worker.apply_event(asked)

    applied = await worker.apply_event(asked)

    assert (applied, len(worker.answers.sent), worker.files.times_written) == (Applied(Outcome.ALREADY_APPLIED), 1, 1)


async def test_adr_0003_a_request_that_a_later_event_overtook_is_still_answered(worker: InMemoryWorker) -> None:
    # RabbitMQ rechazó el pedido (3) y aceptó el cambio siguiente (4), que llegó antes.
    await worker.apply_event(an_event(OWNER, 4, TaskSaved(a_task())))

    applied = await worker.apply_event(request(sequence=3))

    answer = SnapshotRequested(REPORT)
    assert (applied, worker.answers.answers) == (Applied(Outcome.LATE_REQUEST, answer), [answer])
    assert worker.store.owners[OWNER] == an_owner(OWNER, 4, is_complete=False)


async def test_an_incomplete_copy_asks_for_a_full_one_instead_of_calculating(worker: InMemoryWorker) -> None:
    applied = await worker.apply_event(request(sequence=5))

    answer = SnapshotRequested(REPORT)
    assert (applied, worker.answers.answers) == (Applied(Outcome.GAP, answer), [answer])
    assert (worker.files.contents, worker.store.owners[OWNER]) == ({}, an_owner(OWNER, 5, is_complete=False))


@pytest.mark.parametrize("late", [timedelta(0), timedelta(minutes=5)])
@pytest.mark.parametrize("sequence", [3, 5])
async def test_fr_15_a_request_that_nobody_waits_for_is_not_answered(
    worker: InMemoryWorker, late: timedelta, sequence: int
) -> None:
    worker.now = CALCULATED_AT + timedelta(seconds=30) + late

    applied = await worker.apply_event(request(sequence))

    assert applied.report == RequestExpired(REPORT)
    assert (worker.answers.sent, worker.files.contents, last_sequence(worker)) == ([], {}, sequence)


@pytest.mark.parametrize("cause", [ReportFilesUnavailableError(), ValueError()])
async def test_a_report_that_cannot_be_generated_is_answered_at_once(worker: InMemoryWorker, cause: Exception) -> None:
    worker.files.failure = cause

    applied = await worker.apply_event(request())

    answer = ReportFailed(REPORT, cause)
    assert (applied, worker.answers.answers, last_sequence(worker)) == (Applied(Outcome.APPLIED, answer), [answer], 3)


async def test_without_a_confirmation_the_request_stays_pending(worker: InMemoryWorker) -> None:
    worker.answers.failure = AnswersUnavailableError()

    with pytest.raises(AnswersUnavailableError):
        await worker.apply_event(request())

    assert last_sequence(worker) == 2


async def test_a_retry_sends_the_same_answer_without_writing_the_files_again(worker: InMemoryWorker) -> None:
    asked = request()
    worker.answers.failure = AnswersUnavailableError()
    with pytest.raises(AnswersUnavailableError):
        await worker.apply_event(asked)
    worker.answers.failure = None
    worker.now += timedelta(seconds=5)

    await worker.apply_event(asked)

    [answer] = worker.answers.answers
    assert isinstance(answer, ReportGenerated)
    assert (answer.calculated_at, worker.files.times_written, last_sequence(worker)) == (CALCULATED_AT, 1, 3)


async def test_another_request_is_calculated_again(worker: InMemoryWorker) -> None:
    await worker.apply_event(request(3))

    await worker.apply_event(request(4))

    assert worker.files.times_written == 2


async def test_a_retry_after_a_failure_tries_to_write_the_files_again(worker: InMemoryWorker) -> None:
    asked = request()
    worker.files.failure, worker.answers.failure = ReportFilesUnavailableError(), AnswersUnavailableError()
    with pytest.raises(AnswersUnavailableError):
        await worker.apply_event(asked)
    worker.files.failure, worker.answers.failure = None, None

    applied = await worker.apply_event(asked)

    assert isinstance(applied.report, ReportGenerated)


def lose_the_lock_after_writing(worker: InMemoryWorker, monkeypatch: pytest.MonkeyPatch) -> None:
    lock_owner = worker.store.lock_owner

    async def lock_until_there_are_files(owner_id: UUID) -> OwnerCopy:
        if worker.files.contents:
            raise ConnectionError
        return await lock_owner(owner_id)

    monkeypatch.setattr(worker.store, "lock_owner", lock_until_there_are_files)


async def test_a_worker_that_lost_the_lock_while_writing_takes_its_files_back(
    worker: InMemoryWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    lose_the_lock_after_writing(worker, monkeypatch)

    with pytest.raises(ConnectionError):
        await worker.apply_event(request())

    assert (worker.files.times_written, worker.files.contents, worker.answers.sent) == (1, {}, [])


async def test_the_files_taken_back_are_written_again_in_the_next_attempt(
    worker: InMemoryWorker, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = request()
    with monkeypatch.context() as frozen:
        lose_the_lock_after_writing(worker, frozen)
        with pytest.raises(ConnectionError):
            await worker.apply_event(asked)

    await worker.apply_event(asked)

    assert (list(worker.files.contents), len(worker.answers.sent)) == ([f"{REPORT}.csv", f"{REPORT}.json"], 1)


async def test_a_request_registers_the_owner_of_its_files(worker: InMemoryWorker) -> None:
    worker.files.failure = ReportFilesUnavailableError()

    await worker.apply_event(request())

    assert worker.store.reports == {REPORT: (OWNER, CALCULATED_AT)}
