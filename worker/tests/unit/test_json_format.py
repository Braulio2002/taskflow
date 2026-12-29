import json
from datetime import timedelta
from uuid import UUID

from support.events import CREATED_AT, a_task
from support.reports import a_report
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.json_format import JsonFormat


def test_the_file_has_the_summary_and_every_task() -> None:
    pending = a_task('Revisar el "costo" ñ', UUID(int=1))
    completed_at = CREATED_AT + timedelta(minutes=42, milliseconds=1)
    completed = TaskCopy(UUID(int=2), "=1+1", TaskStatus.COMPLETED, CREATED_AT, completed_at)

    content = JsonFormat().render(a_report(completed, pending))

    assert json.loads(content) == {
        "reportId": "01980f4e-5c00-7a10-8000-0000000000a1",
        "calculatedAt": "2026-12-28T21:42:07.512Z",
        "timeZone": "America/Lima",
        "summary": {"total": 2, "pending": 1, "inProgress": 0, "completed": 1, "averageResolutionSeconds": 2520},
        "tasks": [
            {
                "id": "00000000-0000-0000-0000-000000000001",
                "title": 'Revisar el "costo" ñ',
                "status": "pending",
                "createdAt": "2026-12-28T14:00:07.250Z",
                "completedAt": None,
                "resolutionSeconds": None,
            },
            {
                "id": "00000000-0000-0000-0000-000000000002",
                "title": "=1+1",
                "status": "completed",
                "createdAt": "2026-12-28T14:00:07.250Z",
                "completedAt": "2026-12-28T14:42:07.251Z",
                "resolutionSeconds": 2520,
            },
        ],
    }


def test_the_accents_are_readable_in_the_file() -> None:
    assert "Señalización 🎆".encode() in JsonFormat().render(a_report(a_task("Señalización 🎆")))


def test_a_report_without_tasks_has_no_average() -> None:
    assert json.loads(JsonFormat().render(a_report()))["summary"] == {
        "total": 0,
        "pending": 0,
        "inProgress": 0,
        "completed": 0,
        "averageResolutionSeconds": None,
    }
