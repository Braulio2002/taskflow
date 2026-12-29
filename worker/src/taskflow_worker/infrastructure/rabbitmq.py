import asyncio
import logging
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager

import aio_pika
from aio_pika.abc import AbstractChannel, AbstractConnection
from aio_pika.exceptions import AMQPError

from taskflow_worker.infrastructure.failure_reason import failure_reason
from taskflow_worker.infrastructure.settings import RabbitMqSettings

_CONNECT_SECONDS = 5
_CLOSE_SECONDS = 1
# Sin latidos, una red cortada en silencio no se nota nunca.
_HEARTBEAT_SECONDS = 10

logger = logging.getLogger(__name__)


class RabbitMqUnavailableError(Exception):
    """No hay conexión con RabbitMQ, o se perdió a mitad de una operación."""


@asynccontextmanager
async def open_channel(settings: RabbitMqSettings, connection_name: str) -> AsyncIterator[AbstractChannel]:
    with rabbitmq_failures():
        connection = await _connect(settings, connection_name)
    try:
        with rabbitmq_failures():
            async with asyncio.timeout(_CONNECT_SECONDS):
                # Solo cambia algo para quien publica: sin confirmación, o sin una cola que lo reciba, es un error.
                channel = await connection.channel(publisher_confirms=True, on_return_raises=True)
        yield channel
    finally:
        await _close(connection)


@contextmanager
def rabbitmq_failures() -> Iterator[None]:
    """Un solo tipo de error para todas las formas en que aio-pika avisa que perdió la conexión."""
    try:
        yield
    except (AMQPError, OSError, RuntimeError) as error:
        # Con RuntimeError avisa que la conexión o el canal ya estaban cerrados.
        raise RabbitMqUnavailableError from error
    except asyncio.CancelledError as error:
        # aio-pika cancela lo que quedó esperando cuando cae la conexión. Solo es una cancelación de verdad si alguien
        # canceló esta tarea.
        task = asyncio.current_task()
        if task is not None and task.cancelling():
            raise
        raise RabbitMqUnavailableError from error
    except Exception as error:
        # Si el servidor corta sin decir por qué, aio-pika rechaza lo que quedó esperando con un `Exception` a secas.
        if type(error) is not Exception:
            raise
        raise RabbitMqUnavailableError from error


async def _connect(settings: RabbitMqSettings, connection_name: str) -> AbstractConnection:
    key = settings.password.get_secret_value()
    async with asyncio.timeout(_CONNECT_SECONDS):
        return await aio_pika.connect(
            host=settings.host,
            port=settings.port,
            virtualhost=settings.vhost,
            login=settings.user,
            password=key,
            heartbeat=_HEARTBEAT_SECONDS,
            client_properties={"connection_name": connection_name},
        )


async def _close(connection: AbstractConnection) -> None:
    try:
        with rabbitmq_failures():
            async with asyncio.timeout(_CLOSE_SECONDS):
                await connection.close()
    except RabbitMqUnavailableError as error:
        # Ya no hay a quién avisar: RabbitMQ la da por cerrada cuando deja de recibir latidos.
        logger.debug("the connection was not closed cleanly", extra={"reason": failure_reason(error)})
