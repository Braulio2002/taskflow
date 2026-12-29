import asyncio
from collections.abc import Callable
from unittest.mock import Mock

import pytest

from support.logs import is_reported, reports
from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.application.report_files import ReportFilesUnavailableError
from taskflow_worker.infrastructure import daily_cleanup
from taskflow_worker.infrastructure.daily_cleanup import cleaning_every_day

DELETED = "old reports deleted"
FAILED = "could not delete the old reports"


class ScriptedCleanup:
    """Hace lo que le diga la prueba cada vez que la llaman. El último resultado se repite."""

    def __init__(self, *results: int | Exception) -> None:
        self._results = list(results)

    async def __call__(self) -> int:
        match self._results.pop(0) if len(self._results) > 1 else self._results[0]:
            case int(deleted):
                return deleted
            case Exception() as error:
                raise error


@pytest.fixture
def without_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(daily_cleanup, "_DAY_SECONDS", 0)


async def test_it_cleans_as_soon_as_it_starts(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level("INFO")

    async with cleaning_every_day(ScriptedCleanup(3), Mock()):
        await is_reported(caplog, DELETED)

    assert reports(caplog, DELETED)[0]["files"] == 3


@pytest.mark.usefixtures("without_waiting")
@pytest.mark.parametrize("error", [ReportFilesUnavailableError(), CopyStoreUnavailableError(), KeyError()])
async def test_a_failure_is_reported_and_does_not_prevent_the_next_one(
    error: Exception, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")

    async with cleaning_every_day(ScriptedCleanup(error, 1), Mock()):
        await is_reported(caplog, DELETED)

    assert reports(caplog, FAILED)[0]["levelname"] == "ERROR"


@pytest.mark.parametrize("result", [0, KeyError()])
async def test_it_does_not_keep_a_connection_until_the_next_day(
    result: int | Exception, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    closed = Mock(spec=Callable)

    async with cleaning_every_day(ScriptedCleanup(result), closed):
        await is_reported(caplog, FAILED if isinstance(result, Exception) else DELETED)
        closed.assert_called_once_with()


async def test_leaving_does_not_wait_for_a_cleanup_that_hangs() -> None:
    async def hang() -> int:
        return await asyncio.Future()

    async with asyncio.timeout(5), cleaning_every_day(hang, Mock()):
        await asyncio.sleep(0)
