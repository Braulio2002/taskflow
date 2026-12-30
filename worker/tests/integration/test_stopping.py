import asyncio
import signal
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import pytest

from support.events import a_task, an_owner, task_event
from support.logs import NO_DATABASE, is_reported
from support.system import Copy, System
from taskflow_worker import __main__ as worker
from taskflow_worker.infrastructure import backoff, subscription

pytestmark = pytest.mark.usefixtures("signals_as_they_were")


@asynccontextmanager
async def running(system: System) -> AsyncIterator[asyncio.Task[None]]:
    """Como en producción, con las señales conectadas."""
    task = asyncio.create_task(worker.run(system.worker_database, system.worker_rabbitmq, system.report_settings))
    try:
        yield task
    finally:
        task.cancel()
        await asyncio.wait({task})


async def test_sigterm_finishes_the_messages_in_hand_and_takes_no_other(
    system: System, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(subscription, "_MESSAGES_IN_HAND", 2)
    async with running(system) as task:
        owner_id = await system.someone_with_a_task()
        async with system.holding(owner_id):
            await system.queues.publish(
                *(task_event(owner_id, number, a_task(title)) for number, title in enumerate("BCD", start=2))
            )
            await system.is_blocked()
            await system.has_waiting_events(1)
            signal.raise_signal(signal.SIGTERM)
            await asyncio.sleep(0)
        async with asyncio.timeout(5):
            await task

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 3), ["A", "B", "C"])
    await system.has_waiting_events(1)
    assert await system.queues.spent_attempts() == 0


async def test_sigterm_also_stops_a_worker_that_is_waiting_for_its_services(
    system: System, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(backoff, "_FIRST_DELAY_SECONDS", 60)
    monkeypatch.setattr(backoff, "_MAX_DELAY_SECONDS", 60)
    system.database_link.cut()
    async with running(system) as task:
        await is_reported(caplog, NO_DATABASE)
        signal.raise_signal(signal.SIGTERM)

        async with asyncio.timeout(5):
            await task


async def test_a_silent_rabbitmq_does_not_delay_the_stop(system: System) -> None:
    async with system.worker() as silent:
        await silent.starts_consuming()
        system.rabbitmq_link.silence()
        silent.consumer.stop()

        async with asyncio.timeout(5):
            await silent.task
