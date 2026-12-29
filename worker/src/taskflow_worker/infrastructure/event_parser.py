from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from taskflow_worker.domain.event import AccountDeleted, Change, Event, TaskDeleted, TaskSaved, UnknownChange
from taskflow_worker.domain.task_copy import InconsistentCompletionError, TaskCopy, TaskStatus
from taskflow_worker.infrastructure.validation_problems import validation_problems


class MalformedEventError(Exception):
    """No cumple `contracts/events`. Repetirlo no lo va a arreglar."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__(", ".join(problems))
        self.problems = problems


@dataclass(frozen=True, slots=True)
class ReceivedEvent:
    id: UUID
    type: str
    correlation_id: UUID
    event: Event


class _Model(BaseModel):
    """Solo se declara lo que el worker usa. Lo demás se ignora, para que la API pueda agregar campos sin romperlo."""

    model_config = ConfigDict(strict=True, alias_generator=to_camel, extra="ignore")


class _Envelope(_Model):
    id: UUID
    # Un tipo desconocido se acepta y queda en los registros: tiene que parecer un tipo y no cualquier texto.
    type: Annotated[str, Field(max_length=100, pattern=r"^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$")]
    schema_version: Annotated[Literal[1], Field(alias="schema")]
    owner_id: UUID
    sequence: Annotated[int, Field(ge=1, le=2**53 - 1)]
    correlation_id: UUID
    data: dict[str, object]


class _Task(_Model):
    id: UUID
    title: Annotated[str, Field(min_length=1, max_length=200)]
    status: TaskStatus
    created_at: AwareDatetime
    completed_at: AwareDatetime | None


class _TaskSavedData(_Model):
    task: _Task


class _TaskDeletedData(_Model):
    task_id: UUID


class _TaskSavedBody(_Model):
    data: _TaskSavedData


class _TaskDeletedBody(_Model):
    data: _TaskDeletedData


def parse_event(body: bytes) -> ReceivedEvent:
    try:
        envelope = _Envelope.model_validate_json(body)
        change = _parse_change(envelope.type, body)
    except ValidationError as error:
        # Sin la excepción original, que lleva dentro el cuerpo del mensaje.
        raise MalformedEventError(validation_problems(error)) from None
    except InconsistentCompletionError:
        raise MalformedEventError(["data.task.completedAt: does not match the status"]) from None
    event = Event(envelope.owner_id, envelope.sequence, change)
    return ReceivedEvent(envelope.id, envelope.type, envelope.correlation_id, event)


def _parse_change(event_type: str, body: bytes) -> Change:
    match event_type:
        case "task.created" | "task.edited" | "task.status-changed":
            task = _TaskSavedBody.model_validate_json(body).data.task
            return TaskSaved(TaskCopy(task.id, task.title, task.status, task.created_at, task.completed_at))
        case "task.deleted":
            return TaskDeleted(_TaskDeletedBody.model_validate_json(body).data.task_id)
        case "account.deleted":
            return AccountDeleted()
        case _:
            return UnknownChange()
