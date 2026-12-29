import asyncio
import logging
import time
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, suppress
from typing import Protocol, assert_never

from aio_pika.abc import AbstractIncomingMessage

from taskflow_worker.application.apply_event import ApplyEvent
from taskflow_worker.application.copy_store import CopyStore, CopyStoreUnavailableError
from taskflow_worker.domain.owner_copy import Outcome
from taskflow_worker.infrastructure.backoff import Backoff
from taskflow_worker.infrastructure.event_parser import MalformedEventError, ReceivedEvent, parse_event
from taskflow_worker.infrastructure.failure_reason import failure_reason
from taskflow_worker.infrastructure.heartbeat import Heartbeat
from taskflow_worker.infrastructure.json_logging import correlation_id
from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError
from taskflow_worker.infrastructure.subscription import Subscription, Verdict

_IDLE_SECONDS = 3
_PAUSE_BEFORE_RETRY_SECONDS = 1
# RabbitMQ le quita el mensaje a quien no contesta en 30 minutos, y eso gasta un intento.
_HOLD_SECONDS = 600
# Con la espera ya en su tope, más o menos un registro por minuto mientras algo siga caído.
_FAILURES_PER_REPORT = 12

_NO_DATABASE = "the database is not available"

logger = logging.getLogger(__name__)


class CheckedCopyStore(CopyStore, Protocol):
    async def check(self) -> None: ...


class EventConsumer:
    """Aplica los eventos de la cola, de uno en uno y en orden, hasta que le piden parar."""

    def __init__(
        self,
        subscribe: Callable[[], AbstractAsyncContextManager[Subscription]],
        store: CheckedCopyStore,
        heartbeat: Heartbeat,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._subscribe = subscribe
        self._store = store
        self._apply_event = ApplyEvent(store)
        self._heartbeat = heartbeat
        self._clock = clock
        self._backoff = Backoff()
        self._stopping = asyncio.Event()
        self._subscription: Subscription | None = None
        self._is_consuming = False

    def stop(self) -> None:
        """Termina el mensaje que tiene en la mano y no toma otro. Si la base no contesta, lo deja en la cola."""
        self._stopping.set()
        if self._subscription is not None:
            self._subscription.wake_up()

    async def run(self) -> None:
        while not self._stopping.is_set():
            try:
                # Primero la base: sin ella, tomar el turno solo retendría mensajes que otro worker podría guardar.
                await self._store.check()
                if self._stopping.is_set():
                    return
                async with self._subscribe() as subscription:
                    self._subscription = subscription
                    await self._consume(subscription)
            except CopyStoreUnavailableError as error:
                await self._wait_after(_NO_DATABASE, error)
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
            except CopyStoreUnavailableError as error:
                if self._clock() - last_progress >= _HOLD_SECONDS:
                    await subscription.give_back()
                    raise
                # Conserva el mensaje y el turno, y la próxima vuelta toma este mismo. Si los soltara, RabbitMQ le
                # entregaría el siguiente al otro worker antes de recuperar este, y la copia quedaría con un hueco.
                await self._wait_after(_NO_DATABASE, error)
            else:
                last_progress = self._clock()
                self._mark_progress()

    async def _attend(self, subscription: Subscription, message: AbstractIncomingMessage | None) -> None:
        if message is None and not self._stopping.is_set():
            await self._store.check()
            # Pudo llegar uno mientras comprobaba. Si además le pidieron parar, no hay otra vuelta que lo termine.
            message = await subscription.next_message(0)
        if message is not None:
            await self._process(subscription, message)

    async def _process(self, subscription: Subscription, message: AbstractIncomingMessage) -> None:
        verdict = await self._handle(message)
        if self._stopping.is_set():
            if verdict is Verdict.RETRY:
                # Al cerrar la conexión vuelve solo a la cola, con ese intento gastado y delante de los que le siguen.
                return
            # Después de guardar y nunca antes: al dejar de recibir, RabbitMQ entrega lo que sigue al otro worker.
            await subscription.stop_receiving()
        await subscription.answer(message, verdict)

    async def _handle(self, message: AbstractIncomingMessage) -> Verdict:
        try:
            received = parse_event(message.body)
        except MalformedEventError as error:
            fields = {
                "eventId": message.message_id,
                "type": message.type,
                "correlationId": message.correlation_id,
                "problems": error.problems,
            }
            logger.error("malformed event: it goes to the dead letter queue", extra=fields)
            return Verdict.DISCARD
        with correlation_id.set(str(received.correlation_id)):
            return await self._apply(received, _attempt(message))

    async def _apply(self, received: ReceivedEvent, attempt: int) -> Verdict:
        fields: dict[str, object] = {
            "eventId": received.id,
            "type": received.type,
            "ownerId": received.event.owner_id,
            "sequence": received.event.sequence,
        }
        try:
            outcome = await self._apply_event(received.event)
        except CopyStoreUnavailableError as error:
            level, reason = _level_after(self._backoff.failures), failure_reason(error)
            logger.log(level, "could not save the event: it will be tried again", extra={**fields, "reason": reason})
            raise
        except Exception:
            # Falle lo que falle, el mensaje vuelve a la cola: al tercer intento RabbitMQ lo aparta y los demás siguen.
            logger.exception("could not process the event", extra={**fields, "attempt": attempt})
            await self._pause(_PAUSE_BEFORE_RETRY_SECONDS)
            return Verdict.RETRY
        _log_outcome(outcome, fields)
        return Verdict.DONE

    def _mark_progress(self) -> None:
        self._heartbeat.beat()
        self._backoff.reset()
        if not self._is_consuming:
            self._is_consuming = True
            logger.info("consuming events")

    async def _wait_after(self, problem: str, error: Exception) -> None:
        level = _level_after(self._backoff.failures)
        self._is_consuming = False
        seconds = self._backoff.next()
        logger.log(level, problem, extra={"reason": failure_reason(error), "retryInMs": round(seconds * 1000)})
        await self._pause(seconds)

    async def _pause(self, seconds: float) -> None:
        with suppress(TimeoutError):
            async with asyncio.timeout(seconds):
                await self._stopping.wait()


def _level_after(failures: int) -> int:
    """El primer fallo avisa. Si la caída se alarga, no se va a arreglar sola y alguien tiene que mirarla."""
    match divmod(failures, _FAILURES_PER_REPORT):
        case 0, 0:
            return logging.WARNING
        case _, 0:
            return logging.ERROR
        case _:
            return logging.DEBUG


def _attempt(message: AbstractIncomingMessage) -> int:
    match message.headers.get("x-delivery-count"):
        case int(previous):
            return previous + 1
        case _:
            return 1


def _log_outcome(outcome: Outcome, fields: dict[str, object]) -> None:
    match outcome:
        case Outcome.APPLIED:
            logger.info("event applied", extra=fields)
        case Outcome.ALREADY_APPLIED:
            logger.info("event already applied", extra=fields)
        case Outcome.GAP:
            logger.warning("an event is missing: the copy is incomplete", extra=fields)
        case Outcome.UNKNOWN_CHANGE:
            logger.warning("unknown event type: the copy is incomplete", extra=fields)
        case _:
            assert_never(outcome)
