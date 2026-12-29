from typing import ClassVar, Protocol

from taskflow_worker.domain.report import Report


class ReportFormat(Protocol):
    """Una manera de escribir el reporte. Agregar otra es agregar una clase, sin tocar las que hay."""

    extension: ClassVar[str]

    def render(self, report: Report) -> bytes: ...
