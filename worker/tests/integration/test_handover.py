import asyncio

import pytest

from support.events import a_task, an_owner, task_event
from support.logs import NO_DATABASE, is_reported
from support.system import Copy, System
from taskflow_worker.infrastructure import event_consumer, subscription


async def test_a_worker_that_waits_its_turn_counts_as_healthy(system: System) -> None:
    async with system.worker("active") as active, system.worker("waiting") as waiting:
        await asyncio.gather(active.starts_consuming(), waiting.starts_consuming())


async def test_fr_12_the_other_worker_goes_on_in_order_when_the_first_one_stops(
    system: System, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(subscription, "_MESSAGES_IN_HAND", 2)
    async with system.worker("first") as first:
        await first.starts_consuming()
        async with system.worker("second") as second:
            owner_id = await system.someone_with_a_task()
            await second.starts_consuming()
            async with system.holding(owner_id):
                await system.queues.publish(
                    *(task_event(owner_id, number, a_task(title)) for number, title in enumerate("BCD", start=2))
                )
                await system.is_blocked()
                # El otro worker está libre, pero no se adelanta con el que sigue.
                await second.starts_consuming()
                await system.has_waiting_events(1)
                first.consumer.stop()
            await first.stop()
            await system.reaches(owner_id, 4)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 4), ["A", "B", "C", "D"])


async def test_fr_12_a_worker_that_loses_its_database_for_a_moment_keeps_its_turn(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    async with system.worker("first") as first:
        await first.starts_consuming()
        async with system.worker("second", system.services.database_for("worker")) as second:
            owner_id = await system.someone_with_a_task()
            await second.starts_consuming()
            async with system.holding(owner_id):
                await system.queues.publish(task_event(owner_id, 2, a_task("B")), task_event(owner_id, 3, a_task("C")))
                await system.is_blocked()
                system.database_link.cut()
                await is_reported(caplog, NO_DATABASE)
            # El segundo tiene su base y nada que hacer. Si tomara el evento 3, lo guardaría aquí, antes que el 2.
            await second.starts_consuming()
            system.database_link.restore()
            await system.reaches(owner_id, 3)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 3), ["A", "B", "C"])


async def test_a_worker_whose_database_does_not_come_back_hands_its_message_over(
    system: System, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(event_consumer, "_HOLD_SECONDS", 1)
    async with system.worker("first") as first:
        await first.starts_consuming()
        async with system.worker("second", system.services.database_for("worker")) as second:
            owner_id = await system.someone_with_a_task()
            await second.starts_consuming()
            async with system.holding(owner_id):
                await system.queues.publish(task_event(owner_id, 2, a_task("B")))
                await system.is_blocked()
                system.database_link.cut()
            # El primero sigue sin base: solo lo puede guardar el segundo.
            await system.reaches(owner_id, 2)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["A", "B"])


async def test_an_event_that_failed_keeps_its_place_when_its_worker_stops(
    system: System, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    async with system.worker("first") as first:
        await first.starts_consuming()
        async with system.worker("second") as second:
            owner_id = await system.someone_with_a_task()
            await second.starts_consuming()
            caplog.clear()
            with monkeypatch.context() as patch:
                # El primero se queda esperando para reintentar hasta que le piden parar.
                patch.setattr(event_consumer, "_PAUSE_BEFORE_RETRY_SECONDS", 60)
                await system.queues.publish(
                    task_event(owner_id, 2, a_task("Preparar\u0000 la demo")), task_event(owner_id, 3, a_task("C"))
                )
                await is_reported(caplog, "could not process the event")
            await first.stop()
            await system.reaches(owner_id, 3)

    history = [(vars(record)["sequence"], record.message) for record in caplog.records if hasattr(record, "sequence")]
    failure, gap = "could not process the event", "an event is missing: the copy is incomplete"
    assert history == [(2, failure), (2, failure), (2, failure), (3, gap)]
