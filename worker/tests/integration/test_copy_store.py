import asyncio
from collections.abc import Iterator
from dataclasses import replace
from uuid import uuid7

import pytest

from support.events import a_task, an_owner
from support.system import Copy, System
from taskflow_worker.application.apply_event import ApplyEvent
from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.domain.event import AccountDeleted, Event, TaskSaved
from taskflow_worker.domain.owner_copy import Outcome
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


async def test_the_first_event_of_someone_waits_for_the_worker_that_is_already_saving_it(
    system: System, store: PostgresCopyStore, other_store: PostgresCopyStore
) -> None:
    owner_id = uuid7()
    first = Event(owner_id, 1, TaskSaved(a_task("A")))

    async with store.transaction() as copy:
        owner = await copy.lock_owner(owner_id)
        late = asyncio.create_task(ApplyEvent(other_store)(first))
        await system.is_blocked()
        await copy.save_owner(replace(owner, last_sequence=1))

    assert await late is Outcome.ALREADY_APPLIED


async def test_two_workers_with_the_same_event_apply_it_only_once(
    system: System, store: PostgresCopyStore, other_store: PostgresCopyStore
) -> None:
    owner_id = uuid7()
    await ApplyEvent(store)(Event(owner_id, 1, TaskSaved(a_task("A"))))
    second = Event(owner_id, 2, TaskSaved(a_task("B")))

    async with system.holding(owner_id):
        both = asyncio.gather(ApplyEvent(store)(second), ApplyEvent(other_store)(second))
        await system.is_blocked(transactions=2)

    assert sorted(outcome.name for outcome in await both) == ["ALREADY_APPLIED", "APPLIED"]
    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["A", "B"])


async def test_deleting_an_account_leaves_the_others_alone(system: System, store: PostgresCopyStore) -> None:
    leaving, staying = uuid7(), uuid7()
    for owner_id in (leaving, staying):
        await ApplyEvent(store)(Event(owner_id, 1, TaskSaved(a_task("A"))))

    await ApplyEvent(store)(Event(leaving, 2, AccountDeleted()))

    assert await system.copy_of(leaving) == Copy(an_owner(leaving, 2), [])
    assert await system.copy_of(staying) == Copy(an_owner(staying, 1), ["A"])


async def test_a_gap_forgets_the_full_copy_that_was_arriving(system: System, store: PostgresCopyStore) -> None:
    owner_id = uuid7()
    async with store.transaction() as copy:
        owner = await copy.lock_owner(owner_id)
        await copy.save_owner(replace(owner, last_sequence=4, is_complete=False, snapshot_first_sequence=3))

    await ApplyEvent(store)(Event(owner_id, 6, TaskSaved(a_task("A"))))

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 6, is_complete=False), ["A"])


async def test_an_account_that_cannot_enter_finds_the_database_unavailable(system: System) -> None:
    # La cuenta de la API no puede entrar a la base del worker.
    store = PostgresCopyStore(system.services.database_for("api"))

    with pytest.raises(CopyStoreUnavailableError):
        await store.check()
