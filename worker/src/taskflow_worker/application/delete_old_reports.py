from datetime import timedelta

from taskflow_worker.application.clock import Clock
from taskflow_worker.application.copy_store import CopyStore
from taskflow_worker.application.report_files import ReportFiles

# Lo mismo que la API guarda la fila del reporte (ADR 0005).
_RETENTION = timedelta(days=30)


class DeleteOldReports:
    def __init__(self, store: CopyStore, files: ReportFiles, clock: Clock) -> None:
        self._store = store
        self._files = files
        self._clock = clock

    async def __call__(self) -> int:
        """
        Devuelve cuántos archivos borró. Van primero porque son los que tienen datos de la persona: si la base no
        responde, igual se borran, y las filas esperan a la próxima vez.
        """
        limit = self._clock() - _RETENTION
        deleted = await self._files.delete_older_than(limit)
        async with self._store.transaction() as copy:
            await copy.delete_reports_before(limit)
        return deleted
