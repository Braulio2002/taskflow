from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from taskflow_worker.domain.event import ReportRequested
from taskflow_worker.domain.report import Report
from taskflow_worker.domain.task_copy import TaskCopy

REPORT = UUID("01980f4e-5c00-7a10-8000-0000000000a1")
CALCULATED_AT = datetime(2026, 12, 28, 21, 42, 7, 512_000, UTC)
LIMA = ZoneInfo("America/Lima")


def a_report(*tasks: TaskCopy, report_id: UUID = REPORT, time_zone: ZoneInfo = LIMA) -> Report:
    return Report.of(tasks, report_id=report_id, time_zone=time_zone, calculated_at=CALCULATED_AT)


def a_request(report_id: UUID = REPORT) -> ReportRequested:
    return ReportRequested(report_id, "America/Lima", expires_at=CALCULATED_AT + timedelta(seconds=30))


def names_in(folder: Path) -> list[str]:
    return sorted(path.name for path in folder.iterdir())
