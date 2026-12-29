from datetime import timedelta
from uuid import uuid7

import pytest

from support.in_memory_copy_store import InMemoryCopyStore
from support.in_memory_report_files import InMemoryReportFiles
from support.reports import CALCULATED_AT, a_report
from taskflow_worker.application.delete_old_reports import DeleteOldReports
from taskflow_worker.application.report_files import ReportFilesUnavailableError

OWNER, OLD, RECENT = uuid7(), uuid7(), uuid7()
MORE_THAN_A_MONTH = timedelta(days=30, seconds=1)


@pytest.fixture
async def store() -> InMemoryCopyStore:
    store = InMemoryCopyStore()
    await store.save_report(OLD, OWNER, CALCULATED_AT - MORE_THAN_A_MONTH)
    await store.save_report(RECENT, OWNER, CALCULATED_AT - timedelta(days=30))
    return store


@pytest.fixture
async def files() -> InMemoryReportFiles:
    files = InMemoryReportFiles()
    for report_id in (OLD, RECENT):
        await files.write(a_report(report_id=report_id))
    files.dates |= {f"{OLD}.{extension}": CALCULATED_AT - MORE_THAN_A_MONTH for extension in ("csv", "json")}
    return files


async def test_the_reports_of_more_than_thirty_days_are_deleted(
    store: InMemoryCopyStore, files: InMemoryReportFiles
) -> None:
    deleted = await DeleteOldReports(store, files, lambda: CALCULATED_AT)()

    assert (deleted, list(files.contents), list(store.reports)) == (2, [f"{RECENT}.csv", f"{RECENT}.json"], [RECENT])


async def test_a_file_that_could_not_be_deleted_keeps_its_owner(
    store: InMemoryCopyStore, files: InMemoryReportFiles
) -> None:
    files.failure = ReportFilesUnavailableError()

    with pytest.raises(ReportFilesUnavailableError):
        await DeleteOldReports(store, files, lambda: CALCULATED_AT)()

    assert list(store.reports) == [OLD, RECENT]
