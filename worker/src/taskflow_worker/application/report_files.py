from collections.abc import Sequence
from datetime import datetime
from typing import Protocol
from uuid import UUID

from taskflow_worker.application.unavailable import UnavailableError
from taskflow_worker.domain.report import Report


class ReportFilesUnavailableError(UnavailableError):
    """No se puede leer o escribir donde se guardan los reportes."""


class ReportFiles(Protocol):
    async def write(self, report: Report) -> None:
        """Deja todos los archivos del reporte, completos y en lugar de los que hubiera. Si algo falla, ninguno."""
        ...

    async def delete(self, report_ids: Sequence[UUID]) -> None:
        """Borra también lo que una caída haya dejado a medias. Que alguno ya no esté no es un error."""
        ...

    async def delete_older_than(self, moment: datetime) -> int:
        """Devuelve cuántos archivos borró."""
        ...
