from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from uuid import UUID


class TaskStatus(StrEnum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class InconsistentCompletionError(Exception):
    """El promedio de resolución (BR-08) saldría mal con una tarea completada sin fecha, o con fecha sin completar."""


@dataclass(frozen=True, slots=True)
class TaskCopy:
    task_id: UUID
    title: str
    status: TaskStatus
    created_at: datetime
    completed_at: datetime | None

    def __post_init__(self) -> None:
        if (self.status is TaskStatus.COMPLETED) != (self.completed_at is not None):
            raise InconsistentCompletionError
