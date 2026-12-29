import asyncio
import logging
import time
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, suppress

from aio_pika.abc import AbstractIncomingMessage

from taskflow_worker.application.answers import AnswersUnavailableError
from taskflow_worker.application.report_files import ReportFilesUnavailableError
from taskflow_worker.application.unavailable import UnavailableError
from taskflow_worker.infrastructure.backoff import Backoff
from taskflow_worker.infrastructure.event_handler import EventHandler
from taskflow_worker.infrastructure.failure_reason import failure_reason
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError
from taskflow_worker.infrastructure.subscription import Subscription, Verdict

_IDLE_SECONDS = 3
_PAUSE_BEFORE_RETRY_SECONDS = 1
# RabbitMQ le quita el mensaje a quien no contesta en 30 minutos, y eso gasta un intento.
_HOLD_SECONDS = 600

logger = logging.getLogger(__name__)


class EventConsumer:
    """Toma los eventos de la cola, de uno en uno y en orden, hasta que le piden parar."""

    def __init__(
        self,
        subscribe: Callable[[], AbstractAsyncContextManager[Subscription]],
        handler: EventHandler,
        heartbeat: Heartbeat,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._subscribe = subscribe
        self._handler = handler
        self._heartbeat = heartbeat
        self._clock = clock
        self._backoff = Backoff()
        self._stopping = asyncio.Event()
        self._subscription: Subscription | None = None
        self._is_consuming = False

    def stop(self) -> None:
        """Termina el mensaje que tiene en la mano y no toma otro. Si algo no contesta, lo deja en la cola."""
        self._stopping.set()
        if self._subscription is not None:
            self._subscription.wake_up()

    async def run(self) -> None:
        while not self._stopping.is_set():
            try:
                # Primero la base: sin ella, tomar el turno solo retendría mensajes que otro worker podría guardar.
                await self._handler.check()
                if self._stopping.is_set():
                    return
                async with self._subscribe() as subscription:
                    self._subscription = subscription
                    await self._consume(subscription)
            except UnavailableError as error:
                await self._wait_after(_problem_of(error), error)
            except RabbitMqUnavailableError as error:
                await self._wait_after("RabbitMQ is not available", error)
            finally:
                self._subscription = None

    async def _consume(self, subscription: Subscription) -> None:
        last_progress = self._clock()
        while not self._stopping.is_set():
            message = await subscription.next_message(_IDLE_SECONDS)
            try:
                await self._attend(subscription, message)
            except UnavailableError as error:
                if self._clock() - last_progress >= _HOLD_SECONDS:
                    await subscription.give_back()
                    raise
                # Conserva el mensaje y el turno, y la próxima vuelta toma este mismo. Si los soltara, RabbitMQ le
                # entregaría el siguiente al otro worker antes de recuperar este, y la copia quedaría con un hueco.
                await self._wait_after(_problem_of(error), error)
            else:
                last_progress = self._clock()
                self._mark_progress()

    async def _attend(self, subscription: Subscription, message: AbstractIncomingMessage | None) -> None:
        if message is None and not self._stopping.is_set():
            await self._handler.check()
            # Pudo llegar uno mientras comprobaba. Si además le pidieron parar, no hay otra vuelta que lo termine.
            message = await subscription.next_message(0)
        if message is not None:
            await self._process(subscription, message)

    async def _process(self, subscription: Subscription, message: AbstractIncomingMessage) -> None:
        verdict = await self._handler.handle(message, self._backoff.level)
        if verdict is Verdict.RETRY:
            await self._pause(_PAUSE_BEFORE_RETRY_SECONDS)
        if self._stopping.is_set():
            if verdict is Verdict.RETRY:
                # Al cerrar la conexión vuelve solo a la cola, con ese intento gastado y delante de los que le siguen.
                return
            # Después de guardar y nunca antes: al dejar de recibir, RabbitMQ entrega lo que sigue al otro worker.
            await subscription.stop_receiving()
        await subscription.answer(message, verdict)

    def _mark_progress(self) -> None:
        self._heartbeat.beat()
        self._backoff.reset()
        if not self._is_consuming:
            self._is_consuming = True
            logger.info("consuming events")

    async def _wait_after(self, problem: str, error: Exception) -> None:
        level = self._backoff.level
        self._is_consuming = False
        seconds = self._backoff.next()
        logger.log(level, problem, extra={"reason": failure_reason(error), "retryInMs": round(seconds * 1000)})
        await self._pause(seconds)

    async def _pause(self, seconds: float) -> None:
        with suppress(TimeoutError):
            async with asyncio.timeout(seconds):
                await self._stopping.wait()


def _problem_of(error: UnavailableError) -> str:
    match error:
        case AnswersUnavailableError():
            return "RabbitMQ did not confirm an answer"
        case ReportFilesUnavailableError():
            return "the reports folder is not available"
        case _:
            return "the database is not available"
