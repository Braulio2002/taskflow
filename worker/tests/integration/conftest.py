import asyncio
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest

from support.containers import Services, connect, migrate, running_services
from support.network_link import network_link
from support.queues import open_queues
from support.system import System
from taskflow_worker.infrastructure import event_consumer


@pytest.fixture(scope="session")
def services() -> Iterator[Services]:
    with running_services() as services:
        asyncio.run(migrate(services.database_for("migrations")))
        yield services


@pytest.fixture
async def system(services: Services, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[System]:
    # Las mismas esperas que en producción, pero cortas.
    monkeypatch.setattr(event_consumer, "_IDLE_SECONDS", 0.3)
    monkeypatch.setattr(event_consumer, "_PAUSE_BEFORE_RETRY_SECONDS", 0.05)
    worker_database, worker_rabbitmq = services.database_for("worker"), services.rabbitmq_for("worker")
    async with (
        open_queues(services.rabbitmq_for("api"), services.rabbitmq_for("tests")) as queues,
        network_link(worker_database.host, worker_database.port) as database_link,
        network_link(worker_rabbitmq.host, worker_rabbitmq.port) as rabbitmq_link,
    ):
        database = await connect(worker_database)
        await queues.empty()
        system = System(services, queues, database, database_link, rabbitmq_link, tmp_path)
        system.reports.mkdir()
        yield system
        await database.close()
