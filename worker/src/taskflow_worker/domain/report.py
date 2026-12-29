from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus

_SLOWEST_SHOWN = 20
_WEB_ORDER = (TaskStatus.PENDING, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED)


@dataclass(frozen=True, slots=True)
class SlowTask:
    task_id: UUID
    title: str
    resolution_seconds: int


@dataclass(frozen=True, slots=True)
class Figures:
    """Lo que la pantalla muestra de un reporte."""

    pending: int
    in_progress: int
    completed: int
    average_resolution_seconds: int | None
    slowest: tuple[SlowTask, ...]

    @classmethod
    def of(cls, tasks: Sequence[TaskCopy]) -> Figures:
        statuses = [task.status for task in tasks]
        completed = [(resolution, task) for task in tasks if (resolution := task.resolution_ms) is not None]
        # Si dos tardaron lo mismo, primero la más antigua. El identificador solo desempata las creadas a la vez.
        completed.sort(key=lambda timed: (-timed[0], timed[1].created_at, timed[1].task_id))
        return cls(
            pending=statuses.count(TaskStatus.PENDING),
            in_progress=statuses.count(TaskStatus.IN_PROGRESS),
            completed=len(completed),
            average_resolution_seconds=_average_seconds([resolution for resolution, _ in completed]),
            slowest=tuple(
                SlowTask(task.task_id, task.title, resolution // 1000)
                for resolution, task in completed[:_SLOWEST_SHOWN]
            ),
        )


@dataclass(frozen=True, slots=True)
class Report:
    """Foto de las tareas de una persona en un momento."""

    id: UUID
    calculated_at: datetime
    time_zone: ZoneInfo
    figures: Figures
    tasks: tuple[TaskCopy, ...]

    @classmethod
    def of(cls, tasks: Sequence[TaskCopy], *, report_id: UUID, time_zone: ZoneInfo, calculated_at: datetime) -> Report:
        return cls(report_id, calculated_at, time_zone, Figures.of(tasks), _in_web_order(tasks))


def _average_seconds(resolutions_ms: Sequence[int]) -> int | None:
    """BR-08: se promedian los milisegundos y recién el resultado se redondea hacia abajo."""
    return sum(resolutions_ms) // len(resolutions_ms) // 1000 if resolutions_ms else None


def _in_web_order(tasks: Sequence[TaskCopy]) -> tuple[TaskCopy, ...]:
    """Por estado y, dentro de cada uno, primero la más nueva: como las listas de la web."""
    newest_first = sorted(tasks, key=lambda task: (task.created_at, task.task_id), reverse=True)
    return tuple(sorted(newest_first, key=lambda task: _WEB_ORDER.index(task.status)))
