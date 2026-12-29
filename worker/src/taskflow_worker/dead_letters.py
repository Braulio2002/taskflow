"""Muestra los mensajes muertos sin sacarlos de su cola. Entra con un usuario que solo puede leer esas dos colas."""

import asyncio
import logging
import os
import sys

from taskflow_worker.infrastructure.dead_letter_queue import read_dead_letters
from taskflow_worker.infrastructure.json_logging import configure_logging
from taskflow_worker.infrastructure.rabbitmq import open_channel
from taskflow_worker.infrastructure.settings import InvalidSettingsError, RabbitMqSettings, load_rabbitmq_settings

_QUEUES = ("worker.events.dead", "api.results.dead")

# Con `python -m`, este módulo se llama "__main__" y sus registros no contarían como propios.
logger = logging.getLogger("taskflow_worker.dead_letters")


def main() -> int:
    configure_logging("info")
    try:
        asyncio.run(show_dead_letters(load_rabbitmq_settings(os.environ)))
    except InvalidSettingsError as error:
        logger.error("invalid configuration", extra={"problems": error.problems})
        return 1
    except Exception:
        # Falle lo que falle, sale por el registro: lo que imprime Python lleva el texto del error.
        logger.exception("could not read the dead letters")
        return 1
    return 0


async def show_dead_letters(rabbitmq: RabbitMqSettings) -> None:
    async with open_channel(rabbitmq, "taskflow-worker dead letters") as channel:
        for queue in _QUEUES:
            letters = await read_dead_letters(channel, queue)
            logger.info("dead letters in the queue", extra={"queue": queue, "count": len(letters)})
            for letter in letters:
                logger.info("dead letter", extra={"queue": queue, **letter})


if __name__ == "__main__":
    sys.exit(main())
