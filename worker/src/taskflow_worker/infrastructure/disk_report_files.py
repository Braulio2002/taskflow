import asyncio
import os
import re
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID

from taskflow_worker.application.report_files import ReportFilesUnavailableError
from taskflow_worker.domain.report import Report
from taskflow_worker.infrastructure.csv_format import CsvFormat
from taskflow_worker.infrastructure.json_format import JsonFormat
from taskflow_worker.infrastructure.report_format import ReportFormat

# La API lee por el grupo de la carpeta, que los archivos heredan.
_OWNER_WRITES_AND_GROUP_READS = 0o640
_REPORT_NAME = re.compile(r"([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\..+")


class DiskReportFiles:
    """
    Una carpeta compartida con la API, con los archivos de cada reporte (ADR 0005). Todo pasa en otro hilo: con miles de
    tareas, armarlos aquí dejaría a RabbitMQ sin latidos.
    """

    def __init__(self, directory: Path, formats: Sequence[ReportFormat] = (CsvFormat(), JsonFormat())) -> None:
        self._directory = directory
        self._formats = formats

    async def write(self, report: Report) -> None:
        await asyncio.to_thread(self._write, report)

    async def delete(self, report_ids: Sequence[UUID]) -> None:
        if report_ids:
            await asyncio.to_thread(self._delete, frozenset(map(str, report_ids)))

    async def delete_older_than(self, moment: datetime) -> int:
        return await asyncio.to_thread(self._delete_older_than, moment.timestamp())

    def _write(self, report: Report) -> None:
        drafts: dict[Path, Path] = {}
        with _disk_failures():
            try:
                for style in self._formats:
                    self._write_draft(f"{report.id}.{style.extension}", style.render(report), drafts)
                # Recién con todos completos: la API nunca encuentra uno a medias, ni uno sin el otro.
                for draft, final in drafts.items():
                    draft.replace(final)
            except BaseException:
                _undo(drafts)
                raise

    def _write_draft(self, name: str, content: bytes, drafts: dict[Path, Path]) -> None:
        """
        El nombre lleva una parte al azar: si un worker que perdió su conexión todavía escribe el mismo reporte, cada
        uno tiene su borrador.
        """
        with NamedTemporaryFile(dir=self._directory, prefix=f"{name}.", suffix=".tmp", delete=False) as draft:
            drafts[Path(draft.name)] = self._directory / name
            draft.write(content)
            draft.flush()
            os.fchmod(draft.fileno(), _OWNER_WRITES_AND_GROUP_READS)
            # Sin esto, un corte de luz puede dejar el nombre definitivo con un archivo vacío, y la API lo entregaría.
            # Si lo que se pierde es el nombre, ella ya contesta que hay que generar otro.
            os.fsync(draft.fileno())

    def _delete(self, report_ids: frozenset[str]) -> None:
        with _disk_failures():
            for report_id, path in self._files():
                if report_id in report_ids:
                    path.unlink(missing_ok=True)

    def _delete_older_than(self, timestamp: float) -> int:
        with _disk_failures():
            old = [path for _, path in self._files() if _is_older_than(timestamp, path)]
            for path in old:
                path.unlink(missing_ok=True)
        return len(old)

    def _files(self) -> Iterator[tuple[str, Path]]:
        """Solo lo que tiene nombre de reporte: si la carpeta configurada es otra, no se le borra nada."""
        for path in self._directory.iterdir():
            if name := _REPORT_NAME.fullmatch(path.name):
                yield name[1], path


def _undo(drafts: dict[Path, Path]) -> None:
    for draft, final in drafts.items():
        if draft.exists():
            draft.unlink()
        else:
            # Ya tenía su nombre definitivo, y un reporte sin todos sus archivos no se puede ofrecer.
            final.unlink(missing_ok=True)


def _is_older_than(timestamp: float, path: Path) -> bool:
    try:
        return path.lstat().st_mtime < timestamp
    except FileNotFoundError:
        # Era un borrador que acaba de recibir su nombre definitivo.
        return False


@contextmanager
def _disk_failures() -> Iterator[None]:
    try:
        yield
    except OSError as error:
        raise ReportFilesUnavailableError from error
