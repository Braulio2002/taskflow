import asyncio

import pytest
from aio_pika.exceptions import AMQPConnectionError, ChannelInvalidStateError

from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError, rabbitmq_failures


@pytest.mark.parametrize(
    "error",
    [
        AMQPConnectionError(),
        ChannelInvalidStateError(),
        RuntimeError("closed"),
        TimeoutError(),
        Exception(),
        asyncio.CancelledError(),
    ],
)
async def test_every_lost_connection_is_the_same_error(error: BaseException) -> None:
    with pytest.raises(RabbitMqUnavailableError), rabbitmq_failures():
        raise error


async def test_a_real_cancellation_is_not_disguised() -> None:
    async def wait_forever() -> None:
        with rabbitmq_failures():
            await asyncio.Event().wait()

    waiting = asyncio.create_task(wait_forever())
    await asyncio.sleep(0)
    waiting.cancel()

    with pytest.raises(asyncio.CancelledError):
        await waiting


async def test_a_mistake_in_our_code_is_not_disguised() -> None:
    with pytest.raises(KeyError), rabbitmq_failures():
        raise KeyError
