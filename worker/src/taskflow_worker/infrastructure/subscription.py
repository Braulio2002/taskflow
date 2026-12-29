import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from enum import Enum, auto
from typing import assert_never

from aio_pika.abc import AbstractIncomingMessage, AbstractQueue

from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError, open_channel, rabbitmq_failures
from taskflow_worker.infrastructure.settings import RabbitMqSettings

_EVENTS_QUEUE = "worker.events"
_REPLY_SECONDS = 5


class Verdict(Enum):
    """Qué se le contesta a RabbitMQ sobre un mensaje."""

    DONE = auto()
    RETRY = auto()
    """Vuelve a la cola y gasta uno de sus tres intentos."""
    DISCARD = auto()
    """Va directo a la cola de mensajes muertos."""


class ConsumerCancelledError(Exception):
    """RabbitMQ dejó de entregar mensajes con el canal abierto, por ejemplo porque alguien borró la cola."""


class Subscription:
    """
    Los mensajes de la cola del worker, de uno en uno: el siguiente no llega hasta contestar el anterior. El que llegó
    se queda en la mano hasta entonces.
    """

    def __init__(self, queue: AbstractQueue) -> None:
        self._queue = queue
        self._in_hand: AbstractIncomingMessage | None = None
        self._consumer_tag: str | None = None
        self._is_lost = False
        self._why_lost: BaseException | None = None
        self._news = asyncio.Event()

    async def start(self) -> None:
        channel = self._queue.channel
        channel.close_callbacks.add(lambda _, cause: self._lost(cause))
        underlay = await channel.get_underlay_channel()
        underlay.on_consumer_cancel_callbacks.add(lambda _: self._lost(ConsumerCancelledError()))
        await channel.set_qos(prefetch_count=1, timeout=_REPLY_SECONDS)
        self._consumer_tag = await self._queue.consume(self._receive, timeout=_REPLY_SECONDS)

    async def next_message(self, seconds: float) -> AbstractIncomingMessage | None:
        """
        El mensaje que tiene en la mano o, si no hay, el que llegue en ese tiempo. Es `None` si no llega ninguno o si
        `wake_up` corta la espera.
        """
        if self._in_hand is None:
            with suppress(TimeoutError):
                async with asyncio.timeout(seconds):
                    await self._news.wait()
        self._news.clear()
        if self._is_lost:
            raise RabbitMqUnavailableError from self._why_lost
        return self._in_hand

    def wake_up(self) -> None:
        self._news.set()

    async def stop_receiving(self) -> None:
        if self._consumer_tag is not None:
            tag, self._consumer_tag = self._consumer_tag, None
            with rabbitmq_failures():
                await self._queue.cancel(tag, timeout=_REPLY_SECONDS)

    async def answer(self, message: AbstractIncomingMessage, verdict: Verdict) -> None:
        # Antes de contestar: con la respuesta puede llegar ya el siguiente.
        self._in_hand = None
        with rabbitmq_failures():
            match verdict:
                case Verdict.DONE:
                    await message.ack()
                case Verdict.RETRY:
                    await message.reject(requeue=True)
                case Verdict.DISCARD:
                    await message.reject(requeue=False)
                case _:
                    assert_never(verdict)

    async def give_back(self) -> None:
        """
        Deja el turno y devuelve el mensaje que tiene en la mano, sin gastarle un intento. Primero se deja de recibir:
        si no, RabbitMQ lo entrega otra vez por este mismo canal, y al cerrarlo con el mensaje en la mano sí lo gasta.
        A cambio, el worker que toma el turno puede recibir el siguiente antes que este.
        """
        await self.stop_receiving()
        if self._in_hand is not None:
            with rabbitmq_failures():
                await self._in_hand.nack(requeue=True)

    async def _receive(self, message: AbstractIncomingMessage) -> None:
        self._in_hand = message
        self._news.set()

    def _lost(self, cause: BaseException | None) -> None:
        self._is_lost, self._why_lost = True, cause
        self._news.set()


@asynccontextmanager
async def subscribe(settings: RabbitMqSettings) -> AsyncIterator[Subscription]:
    async with open_channel(settings, "taskflow-worker consumer") as channel:
        with rabbitmq_failures():
            # Sin declararla: el usuario del worker no puede crear ni cambiar colas.
            subscription = Subscription(await channel.get_queue(_EVENTS_QUEUE, ensure=False))
            await subscription.start()
        yield subscription
