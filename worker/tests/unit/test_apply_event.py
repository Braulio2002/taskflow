from dataclasses import replace
from uuid import UUID, uuid7

import pytest
from hypothesis import given
from hypothesis import strategies as st

from support.events import a_task, an_owner
from support.in_memory_copy_store import InMemoryCopyStore
from taskflow_worker.application.apply_event import ApplyEvent
from taskflow_worker.domain.event import AccountDeleted, Change, Event, TaskDeleted, TaskSaved, UnknownChange
from taskflow_worker.domain.owner_copy import Outcome

OWNER = uuid7()
TASK_IDS = [uuid7() for _ in range(3)]

changes = st.one_of(
    st.builds(lambda title, task_id: TaskSaved(a_task(title, task_id)), st.text(min_size=1), st.sampled_from(TASK_IDS)),
    st.builds(TaskDeleted, st.sampled_from(TASK_IDS)),
    st.just(AccountDeleted()),
)
histories = st.lists(changes, min_size=1, max_size=12)


async def deliver(events: list[Event]) -> InMemoryCopyStore:
    store = InMemoryCopyStore()
    apply_event = ApplyEvent(store)
    for event in events:
        await apply_event(event)
    return store


def numbered(history: list[Change]) -> list[Event]:
    return [Event(OWNER, sequence, change) for sequence, change in enumerate(history, start=1)]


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

    store = await deliver([Event(OWNER, 3, TaskSaved(task))])

    assert (store.owners[OWNER], tasks_of(store)) == (an_owner(OWNER, 3, is_complete=False), {task.task_id: task})


async def test_an_unknown_change_only_leaves_its_mark() -> None:
    task = a_task()

    store = await deliver(numbered([TaskSaved(task), UnknownChange()]))

    assert (store.owners[OWNER], tasks_of(store)) == (an_owner(OWNER, 2, is_complete=False), {task.task_id: task})


async def test_a_deleted_account_only_loses_its_own_tasks() -> None:
    someone_else, their_task = uuid7(), a_task()

    store = await deliver(
        [Event(someone_else, 1, TaskSaved(their_task)), *numbered([TaskSaved(a_task()), AccountDeleted()])]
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
    assert await ApplyEvent(InMemoryCopyStore())(Event(OWNER, sequence, TaskSaved(a_task()))) is expected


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
