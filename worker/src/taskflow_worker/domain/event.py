from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from taskflow_worker.domain.task_copy import TaskCopy


@dataclass(frozen=True, slots=True)
class TaskSaved:
    """Una tarea creada, editada o que cambió de estado: el evento siempre trae cómo quedó completa."""

    task: TaskCopy


@dataclass(frozen=True, slots=True)
class TaskDeleted:
    task_id: UUID


@dataclass(frozen=True, slots=True)
class AccountDeleted:
    pass


@dataclass(frozen=True, slots=True)
class SnapshotPart:
    """Una parte de la copia completa que la API envía cuando al worker le faltó un evento."""

    part: int
    parts: int
    tasks: tuple[TaskCopy, ...]


@dataclass(frozen=True, slots=True)
class ReportRequested:
    report_id: UUID
    time_zone: str
    expires_at: datetime
    """Desde este momento la API ya dio el reporte por fallido y nadie espera la respuesta."""


@dataclass(frozen=True, slots=True)
class UnknownChange:
    """Un tipo de evento que esta versión no conoce, porque la API se actualizó antes."""


type Change = TaskSaved | TaskDeleted | AccountDeleted | SnapshotPart | ReportRequested | UnknownChange


@dataclass(frozen=True, slots=True)
class Event:
    id: UUID
    correlation_id: UUID
    owner_id: UUID
    sequence: int
    change: Change

    @property
    def changes_a_task(self) -> bool:
        return isinstance(self.change, TaskSaved | TaskDeleted)
