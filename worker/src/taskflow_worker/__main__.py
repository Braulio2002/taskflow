import asyncio
import logging
import os
import signal
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path
from types import FrameType

from taskflow_worker.application.apply_event import ApplyEvent
from taskflow_worker.application.delete_old_reports import DeleteOldReports
from taskflow_worker.application.generate_report import GenerateReport
from taskflow_worker.infrastructure.daily_cleanup import cleaning_every_day
from taskflow_worker.infrastructure.disk_report_files import DiskReportFiles
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.event_handler import EventHandler
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.json_logging import configure_logging
from taskflow_worker.infrastructure.postgres_copy_store import PostgresCopyStore
from taskflow_worker.infrastructure.rabbitmq_answers import RabbitMqAnswers
from taskflow_worker.infrastructure.settings import (
    DatabaseSettings,
    InvalidSettingsError,
    RabbitMqSettings,
    ReportSettings,
    load_database_settings,
    load_logging_settings,
    load_rabbitmq_settings,
    load_report_settings,
)
from taskflow_worker.infrastructure.subscription import subscribe
from taskflow_worker.infrastructure.system_clock import utc_now
from taskflow_worker.infrastructure.time_zones import find_time_zone

# Con `python -m`, este módulo se llama "__main__" y sus registros no contarían como propios.
logger = logging.getLogger("taskflow_worker.main")


def main() -> int:
    configure_logging("info")
    try:
        configure_logging(load_logging_settings(os.environ).level)
        database, rabbitmq = load_database_settings(os.environ), load_rabbitmq_settings(os.environ)
        reports = load_report_settings(os.environ)
    except InvalidSettingsError as error:
        logger.error("invalid configuration", extra={"problems": error.problems})
        return 1
    try:
        asyncio.run(run(database, rabbitmq, reports))
    except Exception:
        # Un fallo que nadie previó: se registra y Docker levanta el worker de nuevo.
        logger.exception("unexpected failure")
        return 1
    logger.info("stopped")
    return 0


async def run(database: DatabaseSettings, rabbitmq: RabbitMqSettings, reports: ReportSettings) -> None:
    async with assemble(database, rabbitmq, reports, Heartbeat()) as consumer:
        _stop_on_signals(consumer)
        await consumer.run()


@asynccontextmanager
async def assemble(
    database: DatabaseSettings, rabbitmq: RabbitMqSettings, reports: ReportSettings, heartbeat: Heartbeat
) -> AsyncIterator[EventConsumer]:
    """Conecta todas las piezas, y las cierra al salir. La limpieza diaria ya va por su lado mientras tanto."""
    store, files = PostgresCopyStore(database), DiskReportFiles(Path(reports.directory))
    answers = RabbitMqAnswers(rabbitmq, utc_now)
    apply_event = ApplyEvent(store, files, GenerateReport(files, answers, utc_now, find_time_zone), utc_now)
    # Con su propia conexión: la otra puede estar a mitad de una transacción.
    cleanup_store = PostgresCopyStore(database)
    try:
        async with cleaning_every_day(DeleteOldReports(cleanup_store, files, utc_now), cleanup_store.close):
            yield EventConsumer(partial(subscribe, rabbitmq), EventHandler(store, apply_event), heartbeat)
    finally:
        await answers.close()
        store.close()


def _stop_on_signals(consumer: EventConsumer) -> None:
    loop = asyncio.get_running_loop()

    def stop(signal_name: str) -> None:
        logger.info("stopping", extra={"signal": signal_name})
        consumer.stop()

    def on_signal(number: int, _: FrameType | None) -> None:
        # La señal puede llegar en medio de otro registro: aquí solo se avisa al bucle, que atiende entre dos tareas.
        # Con el bucle ya cerrado no hay nada que avisar: el worker está saliendo.
        if not loop.is_closed():
            loop.call_soon_threadsafe(stop, signal.Signals(number).name)

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)


if __name__ == "__main__":
    sys.exit(main())
