import json
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid7

from taskflow_worker.domain.event import Change, Event
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.instant import to_instant

# Hacia arriba hasta encontrarlos: mutmut ejecuta las pruebas desde una copia, una carpeta más adentro.
CONTRACTS = next(folder / "contracts" for folder in Path(__file__).parents if (folder / "contracts").is_dir())
CREATED_AT = datetime(2026, 12, 28, 14, 0, 7, 250_000, UTC)

type Json = dict[str, object]


def a_task(
    title: str = "Preparar la demo", task_id: UUID | None = None, *, status: TaskStatus = TaskStatus.PENDING
) -> TaskCopy:
    return TaskCopy(task_id or uuid7(), title, status, CREATED_AT, None)


def a_completed_task(resolution: timedelta, title: str = "Preparar la demo") -> TaskCopy:
    return TaskCopy(uuid7(), title, TaskStatus.COMPLETED, CREATED_AT, CREATED_AT + resolution)


def an_event(owner_id: UUID, sequence: int, change: Change) -> Event:
    return Event(id=uuid7(), correlation_id=uuid7(), owner_id=owner_id, sequence=sequence, change=change)


def an_owner(owner_id: UUID, last_sequence: int, *, is_complete: bool = True, snapshot: int | None = None) -> OwnerCopy:
    return OwnerCopy(owner_id, last_sequence, is_complete, snapshot)


def envelope(event_type: str, data: Json, *, owner_id: UUID, sequence: int) -> Json:
    return {
        "id": str(uuid7()),
        "type": event_type,
        "schema": 1,
        "occurredAt": to_instant(CREATED_AT),
        "ownerId": str(owner_id),
        "sequence": sequence,
        "correlationId": str(uuid7()),
        "causationId": None,
        "data": data,
    }


def task_event(owner_id: UUID, sequence: int, task: TaskCopy, event_type: str = "task.created") -> Json:
    return envelope(event_type, {"task": _task(task)}, owner_id=owner_id, sequence=sequence)


def snapshot_event(owner_id: UUID, sequence: int, tasks: Sequence[TaskCopy], part: tuple[int, int] = (1, 1)) -> Json:
    """`part` es qué parte es y cuántas son."""
    data: Json = {"part": part[0], "parts": part[1], "tasks": [_task(task) for task in tasks]}
    return envelope("snapshot.sent", data, owner_id=owner_id, sequence=sequence)


def request_event(owner_id: UUID, sequence: int, report_id: UUID, expires_at: datetime | None = None) -> Json:
    """Por defecto vence en media hora: solo las pruebas de un pedido vencido miran esa fecha."""
    expires_at = expires_at or datetime.now(UTC) + timedelta(minutes=30)
    data: Json = {"reportId": str(report_id), "timeZone": "America/Lima", "expiresAt": to_instant(expires_at)}
    return envelope("report.requested", data, owner_id=owner_id, sequence=sequence)


def encode(event: Json) -> bytes:
    return json.dumps(event).encode()


def _task(task: TaskCopy) -> Json:
    return {
        "id": str(task.task_id),
        "title": task.title,
        "status": task.status.value,
        "createdAt": to_instant(task.created_at),
        "completedAt": to_instant(task.completed_at) if task.completed_at else None,
    }
