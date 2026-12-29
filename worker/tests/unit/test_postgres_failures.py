import asyncpg
import pytest

from taskflow_worker.infrastructure.postgres_copy_store import is_unavailable


class ValueRejectedByAsyncpgError(asyncpg.InterfaceError, ValueError):
    """Como los errores que asyncpg lanza antes de enviar un valor que no cabe en su columna."""


@pytest.mark.parametrize(
    "error",
    [
        asyncpg.CharacterNotInRepertoireError(),
        asyncpg.CheckViolationError(),
        asyncpg.ForeignKeyViolationError(),
        ValueRejectedByAsyncpgError("does not fit"),
        KeyError(),
    ],
)
def test_a_rejected_content_is_the_fault_of_the_message(error: Exception) -> None:
    assert not is_unavailable(error)


@pytest.mark.parametrize(
    "error",
    [
        ConnectionRefusedError(),
        TimeoutError(),
        asyncpg.InterfaceError("closed"),
        asyncpg.TooManyConnectionsError(),
        asyncpg.CannotConnectNowError(),
        asyncpg.InsufficientPrivilegeError(),
        asyncpg.UndefinedTableError(),
        asyncpg.QueryCanceledError(),
        asyncpg.LockNotAvailableError(),
        asyncpg.InvalidPasswordError(),
    ],
)
def test_any_other_failure_of_postgresql_is_not_the_fault_of_the_message(error: Exception) -> None:
    assert is_unavailable(error)
