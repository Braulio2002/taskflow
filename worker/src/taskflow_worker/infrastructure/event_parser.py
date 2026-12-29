from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from taskflow_worker.domain.event import (
    AccountDeleted,
    Change,
    Event,
    ReportRequested,
    SnapshotPart,
    TaskDeleted,
    TaskSaved,
    UnknownChange,
)
from taskflow_worker.domain.task_copy import InconsistentCompletionError, TaskCopy, TaskStatus
from taskflow_worker.infrastructure.validation_problems import validation_problems


class MalformedEventError(Exception):
    """No cumple `contracts/events`. Repetirlo no lo va a arreglar."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__(", ".join(problems))
        self.problems = problems


@dataclass(frozen=True, slots=True)
class ReceivedEvent:
    type: str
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

    def to_copy(self) -> TaskCopy:
        return TaskCopy(self.id, self.title, self.status, self.created_at, self.completed_at)


class _TaskSavedData(_Model):
    task: _Task


class _TaskDeletedData(_Model):
    task_id: UUID


class _SnapshotSentData(_Model):
    part: Annotated[int, Field(ge=1)]
    parts: Annotated[int, Field(ge=1)]
    tasks: Annotated[list[_Task], Field(max_length=500)]


class _ReportRequestedData(_Model):
    report_id: UUID
    time_zone: Annotated[str, Field(min_length=1, max_length=64)]
    expires_at: AwareDatetime


class _Body[Data: _Model](_Model):
    data: Data


def parse_event(body: bytes) -> ReceivedEvent:
    try:
        envelope = _Envelope.model_validate_json(body)
        change = _parse_change(envelope.type, body)
    except ValidationError as error:
        # Sin la excepción original, que lleva dentro el cuerpo del mensaje.
        raise MalformedEventError(validation_problems(error)) from None
    except InconsistentCompletionError:
        raise MalformedEventError(["completedAt: does not match the status"]) from None
    event = Event(
        id=envelope.id,
        correlation_id=envelope.correlation_id,
        owner_id=envelope.owner_id,
        sequence=envelope.sequence,
        change=change,
    )
    return ReceivedEvent(envelope.type, event)


def _parse_change(event_type: str, body: bytes) -> Change:
    match event_type:
        case "task.created" | "task.edited" | "task.status-changed":
            return TaskSaved(_Body[_TaskSavedData].model_validate_json(body).data.task.to_copy())
        case "task.deleted":
            return TaskDeleted(_Body[_TaskDeletedData].model_validate_json(body).data.task_id)
        case "account.deleted":
            return AccountDeleted()
        case "snapshot.sent":
            snapshot = _Body[_SnapshotSentData].model_validate_json(body).data
            return SnapshotPart(snapshot.part, snapshot.parts, tuple(task.to_copy() for task in snapshot.tasks))
        case "report.requested":
            request = _Body[_ReportRequestedData].model_validate_json(body).data
            return ReportRequested(request.report_id, request.time_zone, request.expires_at)
        case _:
            return UnknownChange()
