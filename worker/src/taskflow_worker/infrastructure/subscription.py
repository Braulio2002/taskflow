import asyncio
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager, suppress
from enum import Enum, auto
from typing import assert_never

from aio_pika.abc import AbstractIncomingMessage, AbstractQueue

from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError, open_channel, rabbitmq_failures
from taskflow_worker.infrastructure.settings import RabbitMqSettings

_EVENTS_QUEUE = "worker.events"
_REPLY_SECONDS = 5
# Cada respuesta espera al disco de RabbitMQ. Con varios en la mano, esa espera se reparte entre todos (ADR 0004).
_MESSAGES_IN_HAND = 20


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
    Los mensajes de la cola del worker, en orden y unos pocos a la vez: los siguientes no llegan hasta contestar los
    anteriores. Los que llegaron se quedan en la mano hasta entonces.
    """

    def __init__(self, queue: AbstractQueue) -> None:
        self._queue = queue
        self._waiting: list[AbstractIncomingMessage] = []
        self._attended: list[tuple[AbstractIncomingMessage, Verdict]] = []
        self._consumer_tag: str | None = None
        self._is_lost = False
        self._why_lost: BaseException | None = None
        self._news = asyncio.Event()

    async def start(self) -> None:
        channel = self._queue.channel
        channel.close_callbacks.add(lambda _, cause: self._lost(cause))
        underlay = await channel.get_underlay_channel()
        underlay.on_consumer_cancel_callbacks.add(lambda _: self._lost(ConsumerCancelledError()))
        await channel.set_qos(prefetch_count=_MESSAGES_IN_HAND, timeout=_REPLY_SECONDS)
        self._consumer_tag = await self._queue.consume(self._receive, timeout=_REPLY_SECONDS)

    @property
    def waiting(self) -> Sequence[AbstractIncomingMessage]:
        """Los que tiene en la mano sin atender. No cambia si después llegan más."""
        return tuple(self._waiting)

    async def wait_for_messages(self, seconds: float) -> None:
        """Si no tiene ninguno sin atender, espera a que llegue. También termina al acabar el tiempo o con `wake_up`."""
        if not self._waiting and not self._is_lost:
            self._news.clear()
            with suppress(TimeoutError):
                async with asyncio.timeout(seconds):
                    await self._news.wait()
        if self._is_lost:
            raise RabbitMqUnavailableError from self._why_lost

    def wake_up(self) -> None:
        self._news.set()

    async def stop_receiving(self) -> None:
        if self._consumer_tag is not None:
            tag, self._consumer_tag = self._consumer_tag, None
            with rabbitmq_failures():
                await self._queue.cancel(tag, timeout=_REPLY_SECONDS)

    def attended(self, count: int, verdict: Verdict) -> None:
        """Los primeros `count` ya no hay que atenderlos. La respuesta sale con `answer`."""
        self._attended += [(message, verdict) for message in self._waiting[:count]]
        self._waiting = self._waiting[count:]

    async def answer(self) -> None:
        answers, self._attended = self._attended, []
        with rabbitmq_failures():
            for message, verdict in answers:
                match verdict:
                    case Verdict.DONE:
                        await message.ack()
                    case Verdict.RETRY:
                        # Los que le siguen vuelven detrás de él, sin gastar un intento, y llegan otra vez en orden.
                        followers, self._waiting = self._waiting, []
                        await message.reject(requeue=True)
                        await _return_to_the_queue(followers)
                    case Verdict.DISCARD:
                        await message.reject(requeue=False)
                    case _:
                        assert_never(verdict)

    async def give_back(self) -> None:
        """
        Deja el turno y devuelve los mensajes que tiene en la mano, sin gastarles un intento. Primero se deja de
        recibir: si no, RabbitMQ los entrega otra vez por este mismo canal, y al cerrarlo con ellos en la mano sí lo
        gastan. A cambio, el worker que toma el turno puede recibir los siguientes antes que estos.
        """
        await self.stop_receiving()
        with rabbitmq_failures():
            await _return_to_the_queue(self._waiting)

    async def _receive(self, message: AbstractIncomingMessage) -> None:
        self._waiting.append(message)
        self._news.set()

    def _lost(self, cause: BaseException | None) -> None:
        self._is_lost, self._why_lost = True, cause
        self._news.set()


async def _return_to_the_queue(messages: Sequence[AbstractIncomingMessage]) -> None:
    for message in messages:
        await message.nack(requeue=True)


@asynccontextmanager
async def subscribe(settings: RabbitMqSettings) -> AsyncIterator[Subscription]:
    async with open_channel(settings, "taskflow-worker consumer") as channel:
        with rabbitmq_failures():
            # Sin declararla: el usuario del worker no puede crear ni cambiar colas.
            subscription = Subscription(await channel.get_queue(_EVENTS_QUEUE, ensure=False))
            await subscription.start()
        yield subscription
