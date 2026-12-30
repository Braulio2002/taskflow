import logging
from collections.abc import Sequence
from typing import Protocol, assert_never

from aio_pika.abc import AbstractIncomingMessage

from taskflow_worker.application.apply_event import Applied, ApplyEvent
from taskflow_worker.application.generate_report import RequestExpired
from taskflow_worker.application.unavailable import UnavailableError
from taskflow_worker.domain.owner_copy import Outcome
from taskflow_worker.infrastructure.event_parser import MalformedEventError, ReceivedEvent, parse_event
from taskflow_worker.infrastructure.failure_reason import failure_reason
from taskflow_worker.infrastructure.json_logging import correlation_id
from taskflow_worker.infrastructure.subscription import Verdict

logger = logging.getLogger(__name__)


class Database(Protocol):
    async def check(self) -> None: ...


class EventHandler:
    """Lleva los mensajes de la cola al caso de uso y decide qué se le contesta a RabbitMQ."""

    def __init__(self, database: Database, apply_event: ApplyEvent) -> None:
        self._database = database
        self._apply_event = apply_event

    async def check(self) -> None:
        """Si algo de lo que necesita para trabajar no responde, `UnavailableError`."""
        await self._database.check()

    async def handle(
        self, messages: Sequence[AbstractIncomingMessage], level_if_unavailable: int
    ) -> tuple[int, Verdict]:
        """Atiende el primero, y con él los que le siguen si todos cambian tareas. Dice cuántos atendió."""
        task_changes = _task_changes_at_the_start(messages)
        if len(task_changes) > 1 and await self._apply_together(task_changes):
            return len(task_changes), Verdict.DONE
        return 1, await self._handle_one(messages[0], level_if_unavailable)

    async def _apply_together(self, changes: Sequence[ReceivedEvent]) -> bool:
        try:
            results = await self._apply_event.together([received.event for received in changes])
        except Exception as error:  # noqa: BLE001 no se guardó ninguno: de uno en uno sale el mismo error con su evento
            # El de la base se avisa al repetirlo. Cualquier otro puede no volver a salir, y hay que saber que pasó.
            level = logging.DEBUG if isinstance(error, UnavailableError) else logging.WARNING
            extra = {"events": len(changes), "reason": failure_reason(error)}
            logger.log(level, "could not apply several events together: they go one by one", extra=extra)
            return False
        for received, applied in zip(changes, results, strict=True):
            with correlation_id.set(str(received.event.correlation_id)):
                _log_result(applied, _fields_of(received))
        return True

    async def _handle_one(self, message: AbstractIncomingMessage, level_if_unavailable: int) -> Verdict:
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
        with correlation_id.set(str(received.event.correlation_id)):
            return await self._apply(received, _attempt(message), level_if_unavailable)

    async def _apply(self, received: ReceivedEvent, attempt: int, level_if_unavailable: int) -> Verdict:
        fields = _fields_of(received)
        try:
            applied = await self._apply_event(received.event)
        except UnavailableError as error:
            extra = {**fields, "reason": failure_reason(error)}
            logger.log(level_if_unavailable, "could not apply the event: it will be tried again", extra=extra)
            raise
        except Exception:
            # Falle lo que falle, el mensaje vuelve a la cola: al tercer intento RabbitMQ lo aparta y los demás siguen.
            logger.exception("could not process the event", extra={**fields, "attempt": attempt})
            return Verdict.RETRY
        _log_result(applied, fields)
        return Verdict.DONE


def _task_changes_at_the_start(messages: Sequence[AbstractIncomingMessage]) -> list[ReceivedEvent]:
    changes: list[ReceivedEvent] = []
    for message in messages:
        try:
            received = parse_event(message.body)
        except MalformedEventError:
            # Queda para cuando sea el primero: ahí se registra y se aparta.
            break
        if not received.event.changes_a_task:
            break
        changes.append(received)
    return changes


def _fields_of(received: ReceivedEvent) -> dict[str, object]:
    event = received.event
    return {"eventId": event.id, "type": received.type, "ownerId": event.owner_id, "sequence": event.sequence}


def _attempt(message: AbstractIncomingMessage) -> int:
    match message.headers.get("x-delivery-count"):
        case int(previous):
            return previous + 1
        case _:
            return 1


def _log_result(applied: Applied, fields: dict[str, object]) -> None:
    match applied.outcome:
        case Outcome.APPLIED:
            logger.info("event applied", extra=fields)
        case Outcome.ALREADY_APPLIED:
            logger.info("event already applied", extra=fields)
        case Outcome.LATE_REQUEST:
            logger.warning("a report request arrived after later events: the copy is incomplete", extra=fields)
        case Outcome.GAP:
            logger.warning("an event is missing: the copy is incomplete", extra=fields)
        case Outcome.UNKNOWN_CHANGE:
            logger.warning("unknown event type: the copy is incomplete", extra=fields)
        case _:
            assert_never(applied.outcome)
    if isinstance(applied.report, RequestExpired):
        # Las demás respuestas las registra quien las envía. Un intento anterior sí pudo generar el reporte.
        extra = {**fields, "reportId": applied.report.report_id}
        logger.warning("the request had expired: this attempt generated nothing", extra=extra)
