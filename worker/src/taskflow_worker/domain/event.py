from dataclasses import dataclass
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
class UnknownChange:
    """Un tipo de evento que esta versión no conoce, porque la API se actualizó antes."""


type Change = TaskSaved | TaskDeleted | AccountDeleted | UnknownChange


@dataclass(frozen=True, slots=True)
class Event:
    owner_id: UUID
    sequence: int
    change: Change
