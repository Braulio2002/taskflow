from typing import Annotated
from uuid import UUID

from aio_pika.abc import AbstractChannel, AbstractIncomingMessage
from pydantic import AwareDatetime, BaseModel, Field, ValidationError, ValidatorFunctionWrapHandler, WrapValidator

from taskflow_worker.infrastructure.rabbitmq import rabbitmq_failures

_REPLY_SECONDS = 5


def _none_if_unreadable(value: object, read: ValidatorFunctionWrapHandler) -> object:
    try:
        return read(value)
    except ValidationError:
        return None


# Aquí llegan justo los mensajes que no se entienden: un dato ilegible no debe ocultar los demás.
type _IfReadable[Value] = Annotated[Value | None, WrapValidator(_none_if_unreadable)]


class _Body(BaseModel):
    owner_id: _IfReadable[UUID] = Field(default=None, alias="ownerId")
    sequence: _IfReadable[int] = None


class _Death(BaseModel):
    """Una entrada de la cabecera `x-death`, que escribe RabbitMQ. La primera es la más reciente."""

    time: _IfReadable[AwareDatetime] = None
    reason: _IfReadable[str] = None


async def read_dead_letters(channel: AbstractChannel, queue_name: str) -> list[dict[str, object]]:
    """Mira todos los mensajes de la cola y los devuelve a su sitio."""
    with rabbitmq_failures():
        queue = await channel.get_queue(queue_name, ensure=False)
        messages: list[AbstractIncomingMessage] = []
        while (message := await queue.get(fail=False, timeout=_REPLY_SECONDS)) is not None:
            messages.append(message)
        if messages:
            # `nack` y no `reject`, que les gastaría un intento cada vez que alguien mira.
            await messages[-1].nack(multiple=True, requeue=True)
    return [_describe(message) for message in messages]


def _describe(message: AbstractIncomingMessage) -> dict[str, object]:
    """Lo necesario para encontrar qué pasó. El título y el resto del cuerpo se quedan en la cola."""
    body, death = _read_body(message.body), _read_death(message)
    return {
        "type": message.type,
        "eventId": message.message_id,
        "ownerId": body.owner_id,
        "sequence": body.sequence,
        "correlationId": message.correlation_id,
        "diedAt": death.time,
        "reason": death.reason,
    }


def _read_body(body: bytes) -> _Body:
    try:
        return _Body.model_validate_json(body)
    except ValidationError:
        return _Body()


def _read_death(message: AbstractIncomingMessage) -> _Death:
    match message.headers.get("x-death"):
        case [dict() as latest, *_]:
            return _Death.model_validate(latest)
        case _:
            return _Death()
