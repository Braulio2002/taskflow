from dataclasses import replace
from datetime import timedelta
from uuid import UUID, uuid7

import pytest

from support.events import CREATED_AT, a_task, an_owner, envelope, task_event
from support.system import Copy, System
from taskflow_worker.domain.task_copy import TaskStatus

# PostgreSQL no guarda el carácter nulo en un texto, pero el contrato sí lo admite.
IMPOSSIBLE_TITLE = "Preparar\u0000 la demo"


@pytest.fixture
def owner_id() -> UUID:
    return uuid7()


async def test_fr_12_the_copy_follows_the_events(system: System, owner_id: UUID) -> None:
    demo, report = a_task("Preparar la demo"), a_task("Enviar el reporte")
    await system.queues.publish(
        task_event(owner_id, 1, demo),
        task_event(owner_id, 2, report),
        task_event(owner_id, 3, replace(demo, title="Preparar la demo del viernes"), "task.edited"),
        envelope("task.deleted", {"taskId": str(report.task_id)}, owner_id=owner_id, sequence=4),
    )

    async with system.worker():
        await system.reaches(owner_id, 4)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 4), ["Preparar la demo del viernes"])


async def test_fr_12_the_copy_keeps_the_status_and_the_dates(system: System, owner_id: UUID) -> None:
    demo, report = a_task("Preparar la demo"), a_task("Enviar el reporte")
    completed_at = CREATED_AT + timedelta(minutes=42)
    completed_demo = replace(demo, status=TaskStatus.COMPLETED, completed_at=completed_at)
    completed_report = replace(report, status=TaskStatus.COMPLETED, completed_at=completed_at)
    reopened_report = replace(report, status=TaskStatus.IN_PROGRESS)
    await system.queues.publish(
        task_event(owner_id, 1, demo),
        task_event(owner_id, 2, report),
        task_event(owner_id, 3, completed_demo, "task.status-changed"),
        task_event(owner_id, 4, completed_report, "task.status-changed"),
        task_event(owner_id, 5, reopened_report, "task.status-changed"),
    )

    async with system.worker():
        await system.reaches(owner_id, 5)

    assert await system.tasks_of(owner_id) == [reopened_report, completed_demo]


async def test_fr_12_a_repeated_event_does_not_undo_a_later_one(system: System, owner_id: UUID) -> None:
    task = a_task("Preparar la demo")
    created = task_event(owner_id, 1, task)
    renamed = task_event(owner_id, 2, replace(task, title="Preparar la demo del viernes"), "task.edited")
    someone_else = uuid7()
    await system.queues.publish(created, renamed, created, task_event(someone_else, 1, a_task()))

    async with system.worker():
        await system.reaches(someone_else, 1)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["Preparar la demo del viernes"])


async def test_a_missing_event_leaves_the_copy_incomplete(system: System, owner_id: UUID) -> None:
    await system.queues.publish(task_event(owner_id, 1, a_task("A")), task_event(owner_id, 3, a_task("C")))

    async with system.worker():
        await system.reaches(owner_id, 3)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 3, is_complete=False), ["A", "C"])


async def test_an_unknown_event_type_leaves_its_mark_and_does_not_block_the_queue(
    system: System, owner_id: UUID
) -> None:
    await system.queues.publish(
        envelope("task.archived", {"taskId": str(uuid7())}, owner_id=owner_id, sequence=1),
        task_event(owner_id, 2, a_task("La siguiente")),
    )

    async with system.worker():
        await system.reaches(owner_id, 2)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2, is_complete=False), ["La siguiente"])


async def test_a_deleted_account_stays_deleted_when_its_events_arrive_again(system: System, owner_id: UUID) -> None:
    created = task_event(owner_id, 1, a_task())
    deleted = envelope("account.deleted", {}, owner_id=owner_id, sequence=2)
    someone_else = uuid7()
    await system.queues.publish(created, deleted, deleted, created, task_event(someone_else, 1, a_task()))

    async with system.worker():
        await system.reaches(someone_else, 1)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), [])


async def test_a_malformed_message_goes_straight_to_the_dead_letters(system: System, owner_id: UUID) -> None:
    malformed = task_event(owner_id, 1, a_task()) | {"schema": 2}
    await system.queues.publish(malformed)

    async with system.worker():
        await system.has_dead_letters()

    assert await system.queues.take_dead_letter() == (str(malformed["id"]), "rejected", 1)


async def test_an_impossible_message_dies_at_the_third_attempt(system: System, owner_id: UUID) -> None:
    impossible = task_event(owner_id, 1, a_task(IMPOSSIBLE_TITLE))
    await system.queues.publish(impossible)

    async with system.worker():
        await system.has_dead_letters()

    assert await system.queues.take_dead_letter() == (str(impossible["id"]), "delivery_limit", 3)


async def test_an_impossible_message_lets_the_rest_through(system: System, owner_id: UUID) -> None:
    await system.queues.publish(
        task_event(owner_id, 1, a_task(IMPOSSIBLE_TITLE)), task_event(owner_id, 2, a_task("La siguiente"))
    )

    async with system.worker():
        await system.reaches(owner_id, 2)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2, is_complete=False), ["La siguiente"])


async def test_fr_12_an_impossible_message_does_not_spoil_the_ones_around_it(system: System, owner_id: UUID) -> None:
    others = [uuid7() for _ in range(6)]
    around = [task_event(other, 1, a_task()) for other in others]
    impossible = task_event(owner_id, 1, a_task(IMPOSSIBLE_TITLE))
    await system.queues.publish(*around[:3], impossible, *around[3:])

    async with system.worker():
        await system.has_dead_letters()
        await system.reaches(others[-1], 1)

    assert [(await system.copy_of(other)).owner for other in others] == [an_owner(other, 1) for other in others]
    assert await system.queues.take_dead_letter() == (str(impossible["id"]), "delivery_limit", 3)
