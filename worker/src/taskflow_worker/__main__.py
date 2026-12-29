import asyncio
import logging
import os
import signal
import sys
from functools import partial
from types import FrameType

from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.json_logging import configure_logging
from taskflow_worker.infrastructure.postgres_copy_store import PostgresCopyStore
from taskflow_worker.infrastructure.settings import (
    DatabaseSettings,
    InvalidSettingsError,
    RabbitMqSettings,
    load_database_settings,
    load_logging_settings,
    load_rabbitmq_settings,
)
from taskflow_worker.infrastructure.subscription import subscribe

# Con `python -m`, este módulo se llama "__main__" y sus registros no contarían como propios.
logger = logging.getLogger("taskflow_worker.main")


def main() -> int:
    configure_logging("info")
    try:
        configure_logging(load_logging_settings(os.environ).level)
        database, rabbitmq = load_database_settings(os.environ), load_rabbitmq_settings(os.environ)
    except InvalidSettingsError as error:
        logger.error("invalid configuration", extra={"problems": error.problems})
        return 1
    try:
        asyncio.run(run(database, rabbitmq))
    except Exception:
        # Un fallo que nadie previó: se registra y Docker levanta el worker de nuevo.
        logger.exception("unexpected failure")
        return 1
    logger.info("stopped")
    return 0


async def run(database: DatabaseSettings, rabbitmq: RabbitMqSettings) -> None:
    store = PostgresCopyStore(database)
    consumer = EventConsumer(partial(subscribe, rabbitmq), store, Heartbeat())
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
    try:
        await consumer.run()
    finally:
        store.close()


if __name__ == "__main__":
    sys.exit(main())
