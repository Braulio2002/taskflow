"""El mismo puerto en disco y en memoria: si pasan las mismas pruebas, los casos de uso no notan la diferencia."""

import asyncio
import errno
import os
import threading
from collections.abc import Sequence
from datetime import datetime, timedelta
from pathlib import Path
from typing import ClassVar, Protocol
from unittest.mock import Mock
from uuid import uuid7

import pytest

from support.events import a_task
from support.in_memory_report_files import InMemoryReportFiles
from support.reports import CALCULATED_AT, a_report
from taskflow_worker.application.report_files import ReportFiles, ReportFilesError
from taskflow_worker.domain.report import Report
from taskflow_worker.infrastructure.csv_format import CsvFormat
from taskflow_worker.infrastructure.disk_report_files import DiskReportFiles
from taskflow_worker.infrastructure.json_format import JsonFormat
from taskflow_worker.infrastructure.report_format import ReportFormat

MONTH = timedelta(days=30)
FORMATS = (CsvFormat(), JsonFormat())


class BrokenFormat:
    extension: ClassVar[str] = "broken"

    def render(self, report: Report) -> bytes:
        raise ValueError(report.id)


class Storage(Protocol):
    """Lo que la prueba necesita ver y cambiar, igual para los dos."""

    def files(self, formats: Sequence[ReportFormat] = FORMATS) -> ReportFiles: ...

    def contents(self) -> dict[str, bytes]: ...

    def set_date(self, name: str, date: datetime) -> None: ...


class Memory:
    def __init__(self) -> None:
        self._files = InMemoryReportFiles()

    def files(self, formats: Sequence[ReportFormat] = FORMATS) -> ReportFiles:
        self._files = InMemoryReportFiles(formats)
        return self._files

    def contents(self) -> dict[str, bytes]:
        return self._files.contents

    def set_date(self, name: str, date: datetime) -> None:
        self._files.dates[name] = date


class Disk:
    def __init__(self, directory: Path) -> None:
        self._directory = directory

    def files(self, formats: Sequence[ReportFormat] = FORMATS) -> ReportFiles:
        return DiskReportFiles(self._directory, formats)

    def contents(self) -> dict[str, bytes]:
        return {path.name: path.read_bytes() for path in self._directory.iterdir()}

    def set_date(self, name: str, date: datetime) -> None:
        os.utime(self._directory / name, (date.timestamp(), date.timestamp()))


@pytest.fixture(params=["disk", "memory"])
def storage(request: pytest.FixtureRequest, tmp_path: Path) -> Storage:
    return Disk(tmp_path) if request.param == "disk" else Memory()


async def test_fr_17_a_report_leaves_one_complete_file_for_each_format(storage: Storage) -> None:
    report = a_report(a_task())

    await storage.files().write(report)

    assert storage.contents() == {
        f"{report.id}.csv": CsvFormat().render(report),
        f"{report.id}.json": JsonFormat().render(report),
    }


async def test_writing_a_report_again_replaces_its_files(storage: Storage) -> None:
    files, repeated = storage.files(), a_report(a_task("Another title"))
    await files.write(a_report(a_task("A title")))

    await files.write(repeated)

    assert storage.contents() == {
        f"{repeated.id}.csv": CsvFormat().render(repeated),
        f"{repeated.id}.json": JsonFormat().render(repeated),
    }


async def test_a_format_that_fails_leaves_no_file_of_the_others(storage: Storage) -> None:
    with pytest.raises(ValueError, match=str(a_report().id)):
        await storage.files([CsvFormat(), BrokenFormat()]).write(a_report())

    assert storage.contents() == {}


async def test_deleting_some_reports_keeps_the_others(storage: Storage) -> None:
    files, kept, first, second = storage.files([CsvFormat()]), uuid7(), uuid7(), uuid7()
    for report_id in (kept, first, second):
        await files.write(a_report(report_id=report_id))

    await files.delete([first, second])

    assert list(storage.contents()) == [f"{kept}.csv"]


async def test_deleting_what_is_no_longer_there_is_harmless(storage: Storage) -> None:
    await storage.files().delete([uuid7()])

    assert storage.contents() == {}


async def test_only_what_is_older_than_the_limit_is_deleted(storage: Storage) -> None:
    files, old, on_the_limit = storage.files(), uuid7(), uuid7()
    for report_id, date in ((old, CALCULATED_AT - MONTH - timedelta(seconds=1)), (on_the_limit, CALCULATED_AT - MONTH)):
        await files.write(a_report(report_id=report_id))
        for style in FORMATS:
            storage.set_date(f"{report_id}.{style.extension}", date)

    deleted = await files.delete_older_than(CALCULATED_AT - MONTH)

    assert (deleted, sorted(storage.contents())) == (2, [f"{on_the_limit}.csv", f"{on_the_limit}.json"])


def names_in(folder: Path) -> list[str]:
    return sorted(path.name for path in folder.iterdir())


def leave_a_file(folder: Path, name: str) -> None:
    (folder / name).touch()


def without_space(_: int) -> None:
    raise OSError(errno.ENOSPC, "No space left on device")


async def test_a_full_disk_leaves_nothing_behind(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(os, "fsync", without_space)

    with pytest.raises(ReportFilesError):
        await DiskReportFiles(tmp_path).write(a_report())

    assert names_in(tmp_path) == []


async def test_a_failure_between_the_two_names_leaves_neither(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    replace = Path.replace

    def fail_with_json(draft: Path, target: Path) -> Path:
        if target.suffix == ".json":
            raise PermissionError
        return replace(draft, target)

    monkeypatch.setattr(Path, "replace", fail_with_json)

    with pytest.raises(ReportFilesError):
        await DiskReportFiles(tmp_path).write(a_report())

    assert names_in(tmp_path) == []


async def test_a_failed_repetition_keeps_the_files_that_were_already_announced(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files, announced = DiskReportFiles(tmp_path), a_report(a_task())
    await files.write(announced)
    monkeypatch.setattr(os, "fsync", without_space)

    with pytest.raises(ReportFilesError):
        await files.write(announced)

    assert names_in(tmp_path) == [f"{announced.id}.csv", f"{announced.id}.json"]


async def test_what_a_crash_left_halfway_goes_with_its_report(tmp_path: Path) -> None:
    report = a_report()
    leave_a_file(tmp_path, f"{report.id}.csv.a1b2c3.tmp")

    await DiskReportFiles(tmp_path).delete([report.id])

    assert names_in(tmp_path) == []


async def test_what_a_crash_left_halfway_also_expires(tmp_path: Path) -> None:
    leave_a_file(tmp_path, f"{uuid7()}.csv.a1b2c3.tmp")

    assert await DiskReportFiles(tmp_path).delete_older_than(datetime.now(CALCULATED_AT.tzinfo) + MONTH) == 1


async def test_a_draft_that_gets_its_final_name_during_the_cleanup_is_left_alone(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    leave_a_file(tmp_path, f"{uuid7()}.csv.a1b2c3.tmp")
    monkeypatch.setattr(Path, "lstat", Mock(side_effect=FileNotFoundError))

    assert await DiskReportFiles(tmp_path).delete_older_than(datetime.now(CALCULATED_AT.tzinfo) + MONTH) == 0


async def test_the_worker_goes_on_with_the_rest_while_it_writes(tmp_path: Path) -> None:
    rest_went_on = threading.Event()

    class SlowFormat:
        extension: ClassVar[str] = "slow"

        def render(self, report: Report) -> bytes:
            assert rest_went_on.wait(timeout=5), report.id
            return b""

    writing = asyncio.create_task(DiskReportFiles(tmp_path, [SlowFormat()]).write(a_report()))
    await asyncio.sleep(0)
    rest_went_on.set()
    await writing

    assert Disk(tmp_path).contents() == {f"{a_report().id}.slow": b""}


async def test_a_file_that_is_not_a_report_is_never_deleted(tmp_path: Path) -> None:
    leave_a_file(tmp_path, "notes.txt")

    # Una carpeta mal configurada puede ser cualquiera: solo se borra lo que tiene nombre de reporte.
    assert await DiskReportFiles(tmp_path).delete_older_than(datetime.now(CALCULATED_AT.tzinfo) + MONTH) == 0
    assert names_in(tmp_path) == ["notes.txt"]


async def test_a_missing_folder_is_reported(tmp_path: Path) -> None:
    files = DiskReportFiles(tmp_path / "missing")

    with pytest.raises(ReportFilesError):
        await files.write(a_report())
    with pytest.raises(ReportFilesError):
        await files.delete([uuid7()])
    with pytest.raises(ReportFilesError):
        await files.delete_older_than(CALCULATED_AT)


async def test_without_reports_to_delete_the_folder_is_not_even_opened(tmp_path: Path) -> None:
    await DiskReportFiles(tmp_path / "missing").delete([])
