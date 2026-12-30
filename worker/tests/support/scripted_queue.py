from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, Mock

from support.events import Json, encode
from taskflow_worker.infrastructure.subscription import Subscription


class ScriptedQueue:
    """
    Una cola sin RabbitMQ, con la suscripción de verdad: la prueba decide cuándo llega un mensaje y cuándo se cae la
    conexión, y mira qué se contestó.
    """

    def __init__(self) -> None:
        self.answers: list[str] = []
        self.times_opened = 0
        self.arrives_while_leaving: Json | None = None
        self._queue = Mock()
        self._queue.channel.get_underlay_channel = AsyncMock(return_value=Mock())
        self._queue.channel.set_qos = AsyncMock()
        self._queue.consume = AsyncMock(return_value="consumer")
        self._queue.cancel = AsyncMock(side_effect=self._cancel)

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[Subscription]:
        subscription = Subscription(self._queue)
        await subscription.start()
        self.times_opened += 1
        yield subscription

    async def deliver(self, event: Json) -> None:
        message = Mock(body=encode(event), headers={})
        message.ack, message.nack, message.reject = (self._noting(answer) for answer in ("ack", "nack", "reject"))
        receive = self._queue.consume.call_args.args[0]
        await receive(message)

    def lose_the_connection(self) -> None:
        on_close = self._queue.channel.close_callbacks.add.call_args.args[0]
        on_close(self._queue.channel, ConnectionResetError())

    async def _cancel(self, *_: object, **__: object) -> None:
        if self.arrives_while_leaving is not None:
            await self.deliver(self.arrives_while_leaving)
        self.answers.append("cancel")

    def _noting(self, answer: str) -> AsyncMock:
        return AsyncMock(side_effect=lambda *_, **__: self.answers.append(answer))
