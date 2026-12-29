import pytest

from support.system import eventually

NO_DATABASE = "the database is not available"
NOT_APPLIED = "could not apply the event: it will be tried again"
NOT_CONFIRMED = "RabbitMQ did not confirm an answer"


def reports(caplog: pytest.LogCaptureFixture, message: str) -> list[dict[str, object]]:
    """Los campos de cada registro con ese mensaje, en orden."""
    return [vars(record) for record in caplog.records if record.message == message]


async def is_reported(caplog: pytest.LogCaptureFixture, message: str, times: int = 1) -> None:
    async def has_been_logged() -> bool:
        return len(reports(caplog, message)) >= times

    await eventually(has_been_logged)
