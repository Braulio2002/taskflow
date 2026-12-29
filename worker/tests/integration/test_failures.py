import asyncio
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from itertools import cycle
from uuid import uuid7

import pytest

from support.containers import connect
from support.events import a_task, an_owner, task_event
from support.logs import is_reported, reports
from support.network_link import NetworkLink
from support.system import Copy, System
from taskflow_worker.infrastructure import event_consumer, postgres_copy_store, rabbitmq

MORE_THAN_THE_THREE_ATTEMPTS = 4
NO_DATABASE = "the database is not available"
NO_RABBITMQ = "RabbitMQ is not available"
NOT_APPLIED = "could not apply the event: it will be tried again"
LONGEST_FIRST_WAIT_MS = 200

type Link = Callable[[System], NetworkLink]


def to_the_database(system: System) -> NetworkLink:
    return system.database_link


def to_rabbitmq(system: System) -> NetworkLink:
    return system.rabbitmq_link


PROBLEMS: dict[Link, str] = {to_the_database: NO_DATABASE, to_rabbitmq: NO_RABBITMQ}


@asynccontextmanager
async def without_permission_to_save(system: System) -> AsyncIterator[None]:
    """La base contesta a la comprobación, pero rechaza cada cambio."""
    migrations = await connect(system.services.database_for("migrations"))
    await migrations.execute("REVOKE UPDATE ON owners FROM taskflow_worker")
    try:
        yield
    finally:
        await migrations.execute("GRANT UPDATE ON owners TO taskflow_worker")
        await migrations.close()


async def test_fr_12_giving_a_message_back_many_times_spends_no_attempt_and_keeps_the_order(
    system: System, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(event_consumer, "_HOLD_SECONDS", 0)
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding(owner_id):
            await system.queues.publish(task_event(owner_id, 2, a_task("B")), task_event(owner_id, 3, a_task("C")))
            await system.is_blocked()
            for _ in range(MORE_THAN_THE_THREE_ATTEMPTS):
                await system.has_waiting_events(1)
                system.database_link.cut()
                await system.has_waiting_events(2)
                system.database_link.restore()
        await system.reaches(owner_id, 3)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 3), ["A", "B", "C"])


async def test_a_message_that_arrives_just_before_giving_up_the_turn_spends_no_attempt(
    system: System, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(event_consumer, "_HOLD_SECONDS", 0)
    async with system.worker() as worker:
        owner_id = await system.someone_with_a_task()
        await worker.starts_consuming()
        async with system.holding_everyone():
            # Sin mensajes que atender, el worker está comprobando la base cuando llega este.
            await system.is_blocked()
            await system.queues.publish(task_event(owner_id, 2, a_task("B")))
            await system.has_waiting_events(0)
            system.database_link.cut()
            await system.has_waiting_events(1)

    assert await system.queues.spent_attempts() == 0


async def test_an_event_that_cannot_be_saved_is_named(system: System, caplog: pytest.LogCaptureFixture) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        blocked = task_event(owner_id, 2, a_task("B"))
        async with system.holding(owner_id):
            await system.queues.publish(blocked)
            await system.is_blocked()
            system.database_link.cut()
            await is_reported(caplog, NOT_APPLIED)

    [report] = reports(caplog, NOT_APPLIED)
    assert (str(report["eventId"]), report["sequence"]) == (blocked["id"], 2)
    assert str(report["reason"]).startswith("CopyStoreUnavailableError from ")


async def test_a_row_that_stays_locked_only_holds_the_worker_for_a_while(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding(owner_id):
            await system.queues.publish(task_event(owner_id, 2, a_task("B")))
            await is_reported(caplog, NOT_APPLIED)
        await system.reaches(owner_id, 2)

    assert "LockNotAvailableError" in str(reports(caplog, NOT_APPLIED)[0]["reason"])


async def test_a_database_that_refuses_every_change_is_tried_less_and_less(
    system: System, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    # Que nunca llegue a la comprobación en reposo, que sí funciona.
    monkeypatch.setattr(event_consumer, "_IDLE_SECONDS", 60)
    owner_id = uuid7()
    await system.queues.publish(task_event(owner_id, 1, a_task("A")))
    async with without_permission_to_save(system), system.worker() as worker:
        await is_reported(caplog, NO_DATABASE, times=4)
        was_beating = worker.heartbeat.exists()

    waits = [int(str(report["retryInMs"])) for report in reports(caplog, NO_DATABASE)]
    assert (waits[3] > 2 * LONGEST_FIRST_WAIT_MS, was_beating) == (True, False)
    # Uno solo, el de apagar el worker con el mensaje en la mano. Los cuatro fallos no gastaron ninguno.
    assert await system.queues.spent_attempts() == 1


async def test_after_a_recovery_the_next_outage_starts_with_a_short_wait(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    async with system.worker() as worker:
        await worker.starts_consuming()
        system.database_link.cut()
        await is_reported(caplog, NO_DATABASE, times=4)
        system.database_link.restore()
        await worker.starts_consuming()
        caplog.clear()
        system.database_link.cut()
        await is_reported(caplog, NO_DATABASE)

    assert int(str(reports(caplog, NO_DATABASE)[0]["retryInMs"])) <= LONGEST_FIRST_WAIT_MS


async def test_fr_12_an_event_saved_just_before_losing_rabbitmq_is_not_applied_twice(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding(owner_id):
            await system.queues.publish(task_event(owner_id, 2, a_task("B")))
            await system.is_blocked()
            system.rabbitmq_link.cut()
        await is_reported(caplog, NO_RABBITMQ)
        system.rabbitmq_link.restore()
        await is_reported(caplog, "event already applied")

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["A", "B"])


@pytest.mark.parametrize(("first", "last"), [(to_the_database, to_rabbitmq), (to_rabbitmq, to_the_database)])
async def test_the_worker_starts_before_its_services(
    system: System, caplog: pytest.LogCaptureFixture, first: Link, last: Link
) -> None:
    caplog.set_level("DEBUG")
    system.database_link.cut()
    system.rabbitmq_link.cut()
    async with system.worker() as worker:
        await is_reported(caplog, NO_DATABASE)
        first(system).restore()
        caplog.clear()
        await is_reported(caplog, PROBLEMS[last], times=2)
        last(system).restore()

        await worker.starts_consuming()


@pytest.mark.parametrize("link", [to_the_database, to_rabbitmq])
async def test_an_idle_worker_notices_an_outage_and_comes_back(
    system: System, caplog: pytest.LogCaptureFixture, link: Link
) -> None:
    caplog.set_level("DEBUG")
    async with system.worker() as worker:
        await worker.starts_consuming()
        link(system).cut()
        await is_reported(caplog, PROBLEMS[link])
        worker.heartbeat.unlink()
        await is_reported(caplog, PROBLEMS[link], times=4)
        was_beating = worker.heartbeat.exists()
        link(system).restore()

        await worker.starts_consuming()

    assert not was_beating


async def test_a_database_that_goes_silent_does_not_hold_the_worker_forever(
    system: System, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(postgres_copy_store, "_QUERY_SECONDS", 0.5)
    async with system.worker() as worker:
        await worker.starts_consuming()
        system.database_link.silence()
        await is_reported(caplog, NO_DATABASE)
        system.database_link.restore()

        await worker.starts_consuming()


async def test_a_rabbitmq_that_goes_silent_does_not_hold_the_worker_forever(
    system: System, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(rabbitmq, "_HEARTBEAT_SECONDS", 1)
    async with system.worker() as worker:
        await worker.starts_consuming()
        system.rabbitmq_link.silence()
        await is_reported(caplog, NO_RABBITMQ)
        system.rabbitmq_link.restore()

        await worker.starts_consuming()


async def test_the_worker_survives_losing_its_queue(system: System, caplog: pytest.LogCaptureFixture) -> None:
    async with system.worker() as worker:
        await worker.starts_consuming()
        await system.queues.recreate_events_queue()
        await is_reported(caplog, NO_RABBITMQ)

        await system.someone_with_a_task()

    assert reports(caplog, NO_RABBITMQ)[0]["reason"] == "RabbitMqUnavailableError from ConsumerCancelledError"


async def test_nfr_04_the_copy_catches_up_in_time_after_a_long_outage_of_the_queue(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    titles = ["A", *(f"Tarea {number:03}" for number in range(2, 101))]
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        system.rabbitmq_link.cut()
        # Hasta que ya espera lo máximo entre intentos: es lo peor que puede encontrar la cola al volver.
        await is_reported(caplog, NO_RABBITMQ, times=6)
        await system.queues.publish(
            *(task_event(owner_id, number, a_task(title)) for number, title in enumerate(titles[1:], start=2))
        )
        system.rabbitmq_link.restore()
        async with asyncio.timeout(30):
            await system.reaches(owner_id, len(titles))

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, len(titles)), titles)


async def test_fr_12_the_copy_ends_up_equal_after_many_cuts(system: System) -> None:
    links, cuts, per_cut = cycle([system.database_link, system.rabbitmq_link]), 10, 10
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        titles = ["A", *(f"Tarea {number:03}" for number in range(2, cuts * per_cut + 2))]
        events = [task_event(owner_id, number, a_task(titles[number - 1])) for number in range(2, len(titles) + 1)]
        for start in range(0, len(events), per_cut):
            # Cada corte encuentra al worker con un mensaje en la mano y otros nueve en la cola.
            async with system.holding(owner_id):
                await system.queues.publish(*events[start : start + per_cut])
                await system.is_blocked()
                link = next(links)
                link.cut()
                link.restore()
            await system.reaches(owner_id, start + per_cut + 1)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, len(titles)), titles)
