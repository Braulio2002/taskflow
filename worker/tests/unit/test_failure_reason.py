import asyncpg
import pytest

from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.infrastructure.failure_reason import failure_reason


def caused_by(cause: Exception) -> CopyStoreUnavailableError:
    error = CopyStoreUnavailableError()
    error.__cause__ = cause
    return error


def raised_while_handling(previous: Exception, *, hiding_it: bool) -> KeyError:
    error = KeyError()
    error.__context__, error.__suppress_context__ = previous, hiding_it
    return error


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (ValueError("a title"), "ValueError"),
        (ConnectionRefusedError(111, "a title"), "ConnectionRefusedError 111"),
        (TimeoutError(), "TimeoutError"),
        (asyncpg.TooManyConnectionsError("a title"), "TooManyConnectionsError 53300"),
        (
            caused_by(asyncpg.TooManyConnectionsError("a title")),
            "CopyStoreUnavailableError from TooManyConnectionsError 53300",
        ),
        (raised_while_handling(TimeoutError(), hiding_it=False), "KeyError from TimeoutError"),
        (raised_while_handling(TimeoutError(), hiding_it=True), "KeyError"),
    ],
)
def test_a_reason_names_the_error_and_its_code_but_never_its_text(error: Exception, reason: str) -> None:
    assert failure_reason(error) == reason


def test_a_chain_that_returns_to_itself_has_an_end() -> None:
    error = KeyError()
    error.__cause__ = caused_by(error)

    assert failure_reason(error) == "KeyError from CopyStoreUnavailableError"
