from collections.abc import Sequence
from dataclasses import replace
from uuid import UUID, uuid7

import pytest
from hypothesis import given
from hypothesis import strategies as st

from support.events import a_task, an_event, an_owner
from support.in_memory_copy_store import InMemoryCopyStore
from support.in_memory_worker import InMemoryWorker
from support.reports import a_request
from taskflow_worker.application.report_files import ReportFilesUnavailableError
from taskflow_worker.domain.event import (
    AccountDeleted,
    Change,
    Event,
    SnapshotPart,
    TaskDeleted,
    TaskSaved,
    UnknownChange,
)
from taskflow_worker.domain.owner_copy import Outcome
from taskflow_worker.domain.task_copy import TaskCopy

OWNER = uuid7()
TASK_IDS = [uuid7() for _ in range(3)]

changes = st.one_of(
    st.builds(lambda title, task_id: TaskSaved(a_task(title, task_id)), st.text(min_size=1), st.sampled_from(TASK_IDS)),
    st.builds(TaskDeleted, st.sampled_from(TASK_IDS)),
    st.just(AccountDeleted()),
)
histories = st.lists(changes, min_size=1, max_size=12)


async def deliver(events: Sequence[Event]) -> InMemoryCopyStore:
    worker = InMemoryWorker()
    for event in events:
        await worker.apply_event(event)
    return worker.store


def numbered(history: list[Change]) -> list[Event]:
    return [an_event(OWNER, sequence, change) for sequence, change in enumerate(history, start=1)]


def tasks_of(store: InMemoryCopyStore, owner_id: UUID = OWNER) -> dict[UUID, object]:
    return dict(store.tasks.get(owner_id, {}))


async def test_fr_12_a_task_event_leaves_the_task_as_the_api_has_it() -> None:
    created = a_task("Preparar la demo")
    edited = replace(created, title="Preparar la demo del viernes")

    store = await deliver(numbered([TaskSaved(created), TaskSaved(edited)]))

    assert tasks_of(store) == {created.task_id: edited}


async def test_fr_12_a_deleted_task_leaves_the_copy() -> None:
    kept, deleted = a_task(), a_task()

    store = await deliver(numbered([TaskSaved(kept), TaskSaved(deleted), TaskDeleted(deleted.task_id)]))

    assert tasks_of(store) == {kept.task_id: kept}


async def test_an_event_after_a_gap_is_still_applied() -> None:
    task = a_task()

    store = await deliver([an_event(OWNER, 3, TaskSaved(task))])

    assert (store.owners[OWNER], tasks_of(store)) == (an_owner(OWNER, 3, is_complete=False), {task.task_id: task})


async def test_an_unknown_change_only_leaves_its_mark() -> None:
    task = a_task()

    store = await deliver(numbered([TaskSaved(task), UnknownChange()]))

    assert (store.owners[OWNER], tasks_of(store)) == (an_owner(OWNER, 2, is_complete=False), {task.task_id: task})


async def test_a_deleted_account_only_loses_its_own_tasks() -> None:
    someone_else, their_task = uuid7(), a_task()

    store = await deliver(
        [an_event(someone_else, 1, TaskSaved(their_task)), *numbered([TaskSaved(a_task()), AccountDeleted()])]
    )

    assert (tasks_of(store), tasks_of(store, someone_else)) == ({}, {their_task.task_id: their_task})


async def test_a_late_event_does_not_bring_back_a_deleted_account() -> None:
    created, deleted = numbered([TaskSaved(a_task()), AccountDeleted()])

    store = await deliver([created, deleted, deleted, created])

    assert (store.owners[OWNER], tasks_of(store)) == (an_owner(OWNER, 2), {})


@pytest.mark.parametrize(
    ("sequence", "expected"), [(1, Outcome.APPLIED), (0, Outcome.ALREADY_APPLIED), (2, Outcome.GAP)]
)
async def test_the_caller_learns_what_happened_to_the_event(sequence: int, expected: Outcome) -> None:
    applied = await InMemoryWorker().apply_event(an_event(OWNER, sequence, TaskSaved(a_task())))

    assert applied.outcome is expected


@given(history=histories, data=st.data())
async def test_fr_12_repeated_deliveries_end_like_a_single_one(history: list[Change], data: st.DataObject) -> None:
    events = numbered(history)
    with_repeats = [
        delivery
        for event in events
        # Tras cada evento nuevo puede repetirse cualquiera de los que ya llegaron.
        for delivery in [event, *data.draw(st.lists(st.sampled_from(events[: event.sequence]), max_size=3))]
    ]

    repeated, single = await deliver(with_repeats), await deliver(events)

    assert (repeated.owners, tasks_of(repeated)) == (single.owners, tasks_of(single))


@given(history=st.lists(changes, min_size=2, max_size=12), data=st.data())
async def test_fr_12_a_lost_event_always_leaves_the_copy_incomplete(history: list[Change], data: st.DataObject) -> None:
    events = numbered(history)
    # El último no puede ser uno de los perdidos: hasta que llega otro después, nadie sabe que falta.
    lost = data.draw(st.sets(st.sampled_from(events[:-1]), min_size=1))

    store = await deliver([event for event in events if event not in lost])

    assert store.owners[OWNER] == an_owner(OWNER, len(events), is_complete=False)


@given(history=histories, data=st.data())
async def test_nothing_survives_an_account_deletion_in_any_order(history: list[Change], data: st.DataObject) -> None:
    events = numbered([*history, AccountDeleted()])
    late = data.draw(st.permutations(events))

    store = await deliver(late)

    assert tasks_of(store) == {}


async def test_a_deleted_account_only_loses_its_own_report_files() -> None:
    worker, someone_else, their_report = InMemoryWorker(), uuid7(), uuid7()
    await worker.apply_event(an_event(someone_else, 1, a_request(their_report)))
    for event in numbered([a_request(uuid7()), a_request(uuid7()), AccountDeleted()]):
        await worker.apply_event(event)

    assert list(worker.files.contents) == [f"{their_report}.csv", f"{their_report}.json"]
    assert list(worker.store.reports) == [their_report]


async def test_an_account_stays_until_its_files_can_be_deleted() -> None:
    worker = InMemoryWorker()
    requested, deleted = numbered([a_request(), AccountDeleted()])
    await worker.apply_event(requested)
    worker.files.failure = ReportFilesUnavailableError()

    with pytest.raises(ReportFilesUnavailableError):
        await worker.apply_event(deleted)

    assert worker.store.owners[OWNER].last_sequence == 1


def snapshot_parts(parts: Sequence[Sequence[TaskCopy]], first_sequence: int) -> list[Event]:
    return [
        an_event(OWNER, first_sequence + index, SnapshotPart(index + 1, len(parts), tuple(tasks)))
        for index, tasks in enumerate(parts)
    ]


async def test_fr_12_a_full_copy_replaces_everything_there_was() -> None:
    old, first, second = a_task("old"), a_task("first"), a_task("second")

    store = await deliver([an_event(OWNER, 3, TaskSaved(old)), *snapshot_parts([[first], [second]], first_sequence=4)])

    assert store.owners[OWNER] == an_owner(OWNER, 5)
    assert tasks_of(store) == {first.task_id: first, second.task_id: second}


@given(sizes=st.lists(st.integers(0, 2), min_size=1, max_size=5), data=st.data())
async def test_fr_12_a_full_copy_is_only_trusted_when_every_part_arrives_in_order(
    sizes: list[int], data: st.DataObject
) -> None:
    parts = snapshot_parts([[a_task() for _ in range(size)] for size in sizes], first_sequence=9)
    # Partes que se pierden, se repiten o llegan en otro orden.
    deliveries = data.draw(st.lists(st.sampled_from(parts), min_size=1, max_size=10))
    first_times = list(dict.fromkeys(event.sequence for event in deliveries))

    store = await deliver([an_event(OWNER, 3, TaskSaved(a_task())), *deliveries])

    assert store.owners[OWNER].is_complete == (first_times == [event.sequence for event in parts])


@given(sizes=st.lists(st.integers(0, 2), min_size=1, max_size=5), data=st.data())
async def test_fr_12_a_trusted_copy_has_exactly_what_the_api_sent(sizes: list[int], data: st.DataObject) -> None:
    sent = [[a_task() for _ in range(size)] for size in sizes]
    parts = snapshot_parts(sent, first_sequence=9)
    with_repeats = [
        delivery
        for index, event in enumerate(parts, start=1)
        for delivery in [event, *data.draw(st.lists(st.sampled_from(parts[:index]), max_size=2))]
    ]

    store = await deliver([an_event(OWNER, 3, TaskSaved(a_task())), *with_repeats])

    assert tasks_of(store) == {task.task_id: task for tasks in sent for task in tasks}


async def test_an_event_after_a_full_copy_is_applied_over_it() -> None:
    sent, later = a_task(), a_task()

    store = await deliver([*snapshot_parts([[sent]], first_sequence=9), an_event(OWNER, 10, TaskSaved(later))])

    assert (store.owners[OWNER], list(tasks_of(store))) == (an_owner(OWNER, 10), [sent.task_id, later.task_id])
