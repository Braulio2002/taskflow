import asyncio
from collections.abc import Iterator
from dataclasses import replace
from datetime import timedelta
from typing import override
from uuid import uuid7
from zoneinfo import ZoneInfo

import pytest

from support.events import a_completed_task, a_task, an_event, an_owner
from support.in_memory_report_files import InMemoryReportFiles
from support.recorded_answers import RecordedAnswers
from support.reports import CALCULATED_AT, a_request
from support.system import Copy, System
from taskflow_worker.application.apply_event import Applied, ApplyEvent
from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.application.generate_report import GenerateReport
from taskflow_worker.domain.event import AccountDeleted, Event, SnapshotPart, TaskSaved
from taskflow_worker.domain.owner_copy import Outcome
from taskflow_worker.domain.report import Report
from taskflow_worker.infrastructure.postgres_copy_store import PostgresCopyStore


@pytest.fixture
def store(system: System) -> Iterator[PostgresCopyStore]:
    store = PostgresCopyStore(system.worker_database)
    yield store
    store.close()


@pytest.fixture
def other_store(system: System) -> Iterator[PostgresCopyStore]:
    store = PostgresCopyStore(system.worker_database)
    yield store
    store.close()


async def apply(store: PostgresCopyStore, event: Event, files: InMemoryReportFiles | None = None) -> Applied:
    files, clock = files or InMemoryReportFiles(), lambda: CALCULATED_AT
    generate_report = GenerateReport(files, RecordedAnswers(), clock, ZoneInfo)
    return await ApplyEvent(store, files, generate_report, clock)(event)


async def test_the_first_event_of_someone_waits_for_the_worker_that_is_already_saving_it(
    system: System, store: PostgresCopyStore, other_store: PostgresCopyStore
) -> None:
    owner_id = uuid7()
    first = an_event(owner_id, 1, TaskSaved(a_task("A")))

    async with store.transaction() as copy:
        owner = await copy.lock_owner(owner_id)
        late = asyncio.create_task(apply(other_store, first))
        await system.is_blocked()
        await copy.save_owner(replace(owner, last_sequence=1))

    assert (await late).outcome is Outcome.ALREADY_APPLIED


async def test_two_workers_with_the_same_event_apply_it_only_once(
    system: System, store: PostgresCopyStore, other_store: PostgresCopyStore
) -> None:
    owner_id = uuid7()
    await apply(store, an_event(owner_id, 1, TaskSaved(a_task("A"))))
    second = an_event(owner_id, 2, TaskSaved(a_task("B")))

    async with system.holding(owner_id):
        both = asyncio.gather(apply(store, second), apply(other_store, second))
        await system.is_blocked(transactions=2)

    assert sorted(applied.outcome.name for applied in await both) == ["ALREADY_APPLIED", "APPLIED"]
    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["A", "B"])


async def test_deleting_an_account_leaves_the_others_alone(system: System, store: PostgresCopyStore) -> None:
    leaving, staying = uuid7(), uuid7()
    for owner_id in (leaving, staying):
        await apply(store, an_event(owner_id, 1, TaskSaved(a_task("A"))))

    await apply(store, an_event(leaving, 2, AccountDeleted()))

    assert await system.copy_of(leaving) == Copy(an_owner(leaving, 2), [])
    assert await system.copy_of(staying) == Copy(an_owner(staying, 1), ["A"])


async def test_a_gap_forgets_the_full_copy_that_was_arriving(system: System, store: PostgresCopyStore) -> None:
    owner_id = uuid7()
    async with store.transaction() as copy:
        owner = await copy.lock_owner(owner_id)
        await copy.save_owner(replace(owner, last_sequence=4, is_complete=False, snapshot_first_sequence=3))

    await apply(store, an_event(owner_id, 6, TaskSaved(a_task("A"))))

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 6, is_complete=False), ["A"])


async def test_an_account_that_cannot_enter_finds_the_database_unavailable(system: System) -> None:
    # La cuenta de la API no puede entrar a la base del worker.
    store = PostgresCopyStore(system.services.database_for("api"))

    with pytest.raises(CopyStoreUnavailableError):
        await store.check()


async def test_without_access_to_the_reports_the_database_is_unavailable(
    system: System, store: PostgresCopyStore
) -> None:
    # Como una base a la que le falta la migración de esa tabla.
    async with system.without_permission("SELECT", "report_files"):
        with pytest.raises(CopyStoreUnavailableError):
            await store.check()


async def test_a_report_written_after_losing_the_database_leaves_no_files(
    system: System, store: PostgresCopyStore
) -> None:
    class FilesThatOutliveTheConnection(InMemoryReportFiles):
        @override
        async def write(self, report: Report) -> None:
            await super().write(report)
            system.database_link.cut()

    files = FilesThatOutliveTheConnection()

    with pytest.raises(CopyStoreUnavailableError):
        await apply(store, an_event(uuid7(), 1, a_request()), files)

    assert (files.times_written, files.contents) == (1, {})


async def test_fr_12_a_full_copy_is_read_back_exactly_as_it_arrived(store: PostgresCopyStore) -> None:
    owner_id, title = uuid7(), "Avisar al área contable 🧾"
    sent = [a_task(title), a_completed_task(timedelta(microseconds=1), title)]
    await apply(store, an_event(owner_id, 1, TaskSaved(a_task("Una que ya no existe"))))

    await apply(store, an_event(owner_id, 2, SnapshotPart(1, 1, tuple(sent))))

    async with store.transaction() as copy:
        found = await copy.tasks_of(owner_id)
    assert sorted(found, key=lambda task: task.task_id) == sent


async def test_a_task_that_comes_twice_in_the_same_part_is_saved_once(system: System, store: PostgresCopyStore) -> None:
    owner_id, task = uuid7(), a_task("A")

    await apply(store, an_event(owner_id, 1, SnapshotPart(1, 1, (task, replace(task, title="B")))))

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 1), ["B"])


async def test_deleting_reports_only_reaches_those_of_the_person_or_the_date(
    system: System, store: PostgresCopyStore
) -> None:
    someone, someone_else, old, recent, foreign = (uuid7() for _ in range(5))
    async with store.transaction() as copy:
        await copy.lock_owner(someone)
        await copy.lock_owner(someone_else)
        await copy.save_report(old, someone, CALCULATED_AT - timedelta(microseconds=1))
        await copy.save_report(recent, someone, CALCULATED_AT)
        # Repetirlo no le cambia ni la persona ni la fecha.
        await copy.save_report(recent, someone_else, CALCULATED_AT - timedelta(days=1))
        await copy.save_report(foreign, someone_else, CALCULATED_AT)

    async with store.transaction() as copy:
        await copy.delete_reports_before(CALCULATED_AT)
        deleted = await copy.delete_reports_of(someone)

    assert (deleted, await system.reports_of(someone), await system.reports_of(someone_else)) == (
        [recent],
        [],
        [foreign],
    )
