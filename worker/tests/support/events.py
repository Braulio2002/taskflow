import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid7

from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus

CONTRACTS = Path(__file__).parents[3] / "contracts" / "events"
CREATED_AT = datetime(2026, 12, 28, 14, 0, 7, 250_000, UTC)

type Json = dict[str, object]


def a_task(title: str = "Preparar la demo", task_id: UUID | None = None) -> TaskCopy:
    return TaskCopy(task_id or uuid7(), title, TaskStatus.PENDING, CREATED_AT, None)


def an_owner(owner_id: UUID, last_sequence: int, *, is_complete: bool = True, snapshot: int | None = None) -> OwnerCopy:
    return OwnerCopy(owner_id, last_sequence, is_complete, snapshot)


def envelope(event_type: str, data: Json, *, owner_id: UUID, sequence: int) -> Json:
    return {
        "id": str(uuid7()),
        "type": event_type,
        "schema": 1,
        "occurredAt": _as_the_api(CREATED_AT),
        "ownerId": str(owner_id),
        "sequence": sequence,
        "correlationId": str(uuid7()),
        "causationId": None,
        "data": data,
    }


def task_event(owner_id: UUID, sequence: int, task: TaskCopy, event_type: str = "task.created") -> Json:
    data: Json = {
        "task": {
            "id": str(task.task_id),
            "title": task.title,
            "status": task.status.value,
            "createdAt": _as_the_api(task.created_at),
            "completedAt": _as_the_api(task.completed_at) if task.completed_at else None,
        }
    }
    return envelope(event_type, data, owner_id=owner_id, sequence=sequence)


def encode(event: Json) -> bytes:
    return json.dumps(event).encode()


def _as_the_api(date: datetime) -> str:
    """Con milisegundos y `Z`, como las escribe JavaScript y las pide el contrato."""
    return date.isoformat(timespec="milliseconds").replace("+00:00", "Z")
