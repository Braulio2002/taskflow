import csv
import io
import re
from datetime import datetime
from typing import ClassVar
from zoneinfo import ZoneInfo

from taskflow_worker.domain.report import Report
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus

_HEADER = ("Tarea", "Estado", "Creada", "Completada", "Tardó (minutos)")
_STATUS_NAMES = {
    TaskStatus.PENDING: "Pendiente",
    TaskStatus.IN_PROGRESS: "En curso",
    TaskStatus.COMPLETED: "Completada",
}
# Excel ejecuta como fórmula la celda que empieza así, aunque sea el título de una tarea. Los cuatro últimos son los
# mismos signos en ancho completo, que también acepta.
_FORMULA_START = re.compile(r"\s*[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]")


class CsvFormat:
    """Para abrirlo en Excel con la configuración de Perú: sin el BOM pierde las tildes, y con comas las columnas."""

    extension: ClassVar[str] = "csv"

    def render(self, report: Report) -> bytes:
        text = io.StringIO(newline="")
        writer = csv.writer(text, delimiter=";", lineterminator="\r\n", quoting=csv.QUOTE_ALL)
        writer.writerow(_HEADER)
        writer.writerows(_row(task, report.time_zone) for task in report.tasks)
        return text.getvalue().encode("utf-8-sig")


def _row(task: TaskCopy, time_zone: ZoneInfo) -> tuple[str, ...]:
    return (
        _as_text(task.title),
        _STATUS_NAMES[task.status],
        _local_date(task.created_at, time_zone),
        "" if task.completed_at is None else _local_date(task.completed_at, time_zone),
        "" if task.resolution_ms is None else str(task.resolution_ms // 60_000),
    )


def _as_text(cell: str) -> str:
    return f"'{cell}" if _FORMULA_START.match(cell) else cell


def _local_date(moment: datetime, time_zone: ZoneInfo) -> str:
    return moment.astimezone(time_zone).strftime("%Y-%m-%d %H:%M:%S")
