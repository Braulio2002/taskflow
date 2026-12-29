import json
from typing import ClassVar

from taskflow_worker.domain.report import Report
from taskflow_worker.domain.task_copy import TaskCopy
from taskflow_worker.infrastructure.instant import to_instant


class JsonFormat:
    """Para otro programa: los datos sin formato y las fechas en UTC."""

    extension: ClassVar[str] = "json"

    def render(self, report: Report) -> bytes:
        figures = report.figures
        document = {
            "reportId": str(report.id),
            "calculatedAt": to_instant(report.calculated_at),
            "timeZone": report.time_zone.key,
            "summary": {
                "total": len(report.tasks),
                "pending": figures.pending,
                "inProgress": figures.in_progress,
                "completed": figures.completed,
                "averageResolutionSeconds": figures.average_resolution_seconds,
            },
            "tasks": [_task(task) for task in report.tasks],
        }
        return json.dumps(document, ensure_ascii=False).encode()


def _task(task: TaskCopy) -> dict[str, object]:
    return {
        "id": str(task.task_id),
        "title": task.title,
        "status": task.status.value,
        "createdAt": to_instant(task.created_at),
        "completedAt": None if task.completed_at is None else to_instant(task.completed_at),
        "resolutionSeconds": None if task.resolution_ms is None else task.resolution_ms // 1000,
    }
