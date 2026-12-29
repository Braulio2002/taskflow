from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from uuid import UUID

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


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

    @property
    def resolution_ms(self) -> int | None:
        """
        Desde que se creó hasta que se completó (BR-03). Cada fecha pierde sus microsegundos antes de restar: la API
        solo ve milisegundos, y el promedio de los dos tiene que ser el mismo.
        """
        if self.completed_at is None:
            return None
        return _milliseconds(self.completed_at) - _milliseconds(self.created_at)


def _milliseconds(moment: datetime) -> int:
    return (moment - _EPOCH) // timedelta(milliseconds=1)
