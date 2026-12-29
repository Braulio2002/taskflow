from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from support.reports import CALCULATED_AT
from taskflow_worker.domain.report import Report
from taskflow_worker.infrastructure.csv_format import CsvFormat
from taskflow_worker.infrastructure.json_format import JsonFormat
from taskflow_worker.infrastructure.report_format import ReportFormat


class InMemoryReportFiles:
    """Cumple el mismo puerto que la carpeta, y pasa sus mismas pruebas (`test_report_files.py`)."""

    def __init__(self, formats: Sequence[ReportFormat] = (CsvFormat(), JsonFormat())) -> None:
        self.contents: dict[str, bytes] = {}
        self.dates: dict[str, datetime] = {}
        self.times_written = 0
        self.failure: Exception | None = None
        self._formats = formats

    async def write(self, report: Report) -> None:
        if self.failure is not None:
            raise self.failure
        written = {f"{report.id}.{style.extension}": style.render(report) for style in self._formats}
        self.contents |= written
        self.dates |= dict.fromkeys(written, CALCULATED_AT)
        self.times_written += 1

    async def delete(self, report_ids: Sequence[UUID]) -> None:
        if self.failure is not None:
            raise self.failure
        prefixes = tuple(f"{report_id}." for report_id in report_ids)
        self._keep([name for name in self.contents if not name.startswith(prefixes)])

    async def delete_older_than(self, moment: datetime) -> int:
        if self.failure is not None:
            raise self.failure
        before = len(self.contents)
        self._keep([name for name in self.contents if self.dates[name] >= moment])
        return before - len(self.contents)

    def _keep(self, names: Sequence[str]) -> None:
        self.contents = {name: self.contents[name] for name in names}
