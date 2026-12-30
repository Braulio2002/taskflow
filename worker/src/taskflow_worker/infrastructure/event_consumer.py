import asyncio
import logging
import time
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, suppress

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
# RabbitMQ le quita los mensajes a quien no contesta en 30 minutos, y eso gasta un intento.
_HOLD_SECONDS = 600

logger = logging.getLogger(__name__)


class EventConsumer:
    """Atiende los eventos de la cola, en orden, hasta que le piden parar."""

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
        """Termina los mensajes que tiene en la mano y no toma otros. Si algo no contesta, los deja en la cola."""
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
            try:
                await self._attend(subscription)
            except UnavailableError as error:
                if self._clock() - last_progress >= _HOLD_SECONDS:
                    await subscription.give_back()
                    raise
                # Conserva los mensajes y el turno, y la próxima vuelta empieza por el mismo. Si los soltara, el otro
                # worker recibiría los siguientes antes de que RabbitMQ recupere estos: la copia quedaría con un hueco.
                await self._wait_after(_problem_of(error), error)
            else:
                last_progress = self._clock()
                self._mark_progress()

    async def _attend(self, subscription: Subscription) -> None:
        await subscription.wait_for_messages(_IDLE_SECONDS)
        if not subscription.waiting and not self._stopping.is_set():
            await self._handler.check()
            # Pudo llegar uno mientras comprobaba. Si además le pidieron parar, no hay otra vuelta que lo termine.
            await subscription.wait_for_messages(0)
        if subscription.waiting:
            await self._process(subscription)

    async def _process(self, subscription: Subscription) -> None:
        can_answer = await self._handle_next(subscription)
        if self._stopping.is_set() and not (can_answer and await self._finish(subscription)):
            # Al cerrar la conexión vuelven solos a la cola, con ese intento gastado y delante de los que les siguen.
            return
        await subscription.answer()

    async def _finish(self, subscription: Subscription) -> bool:
        """Termina lo que tiene en la mano sin contestar todavía, porque cada respuesta traería otro mensaje."""
        if not await self._handle_all(subscription):
            return False
        # Después de guardar y nunca antes: al dejar de recibir, RabbitMQ entrega lo que sigue al otro worker.
        await subscription.stop_receiving()
        # Pudo llegar otro justo antes.
        return await self._handle_all(subscription)

    async def _handle_all(self, subscription: Subscription) -> bool:
        while subscription.waiting:
            if not await self._handle_next(subscription):
                return False
        return True

    async def _handle_next(self, subscription: Subscription) -> bool:
        """Es falso si hay que repetir el mensaje: los que le siguen no se pueden atender antes que él."""
        count, verdict = await self._handler.handle(subscription.waiting, self._backoff.level)
        if verdict is Verdict.RETRY:
            await self._pause(_PAUSE_BEFORE_RETRY_SECONDS)
        subscription.attended(count, verdict)
        return verdict is not Verdict.RETRY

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
