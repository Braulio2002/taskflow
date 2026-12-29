import json
import logging
import sys
from uuid import UUID

import asyncpg
import pytest

from taskflow_worker.infrastructure.json_logging import configure_logging, correlation_id
from taskflow_worker.infrastructure.settings import LogLevel

# Sin tildes: JSON las escribe escapadas, y la prueba no encontraría el título aunque estuviera en el registro.
TITLE = "Preparar la demo"
OWNER = UUID("01980f4e-5c00-7a10-8000-000000000001")

own = logging.getLogger("taskflow_worker.tests")
library = logging.getLogger("aiormq.connection")

pytestmark = pytest.mark.usefixtures("logging_as_it_was")


def last_line(capsys: pytest.CaptureFixture[str]) -> dict[str, object]:
    entry = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert isinstance(entry, dict)
    return entry


def test_a_record_is_one_json_line_with_the_names_of_the_api(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("info")

    own.info("event applied", extra={"ownerId": OWNER, "sequence": 5})

    entry = last_line(capsys)
    assert str(entry.pop("time")).endswith("Z")
    assert entry == {
        "level": "info",
        "service": "worker",
        "ownerId": str(OWNER),
        "sequence": 5,
        "message": "event applied",
    }


def test_a_record_carries_the_correlation_id_of_its_event(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("info")

    with correlation_id.set("7f3a91c2"):
        own.info("event applied")

    assert last_line(capsys)["correlationId"] == "7f3a91c2"


@pytest.mark.parametrize(("level", "lines"), [("debug", 4), ("info", 3), ("warn", 2), ("error", 1)])
def test_the_level_decides_what_is_written(capsys: pytest.CaptureFixture[str], level: LogLevel, lines: int) -> None:
    configure_logging(level)

    for write in (own.debug, own.info, own.warning, own.error):
        write("something happened")

    assert len(capsys.readouterr().out.splitlines()) == lines


def test_an_error_says_what_failed_and_where_but_not_its_text(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("info")

    try:
        raise asyncpg.CheckViolationError(f"Failing row contains ({TITLE})")
    except asyncpg.CheckViolationError:
        own.exception("could not process the event")

    line = capsys.readouterr().out
    assert TITLE not in line
    entry = json.loads(line)
    assert (entry["reason"], "test_json_logging.py" in entry["stack"][0]) == ("CheckViolationError 23514", True)


def test_a_library_record_never_shows_its_values(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("debug")

    library.warning("Message %r lost", TITLE)

    entry = last_line(capsys)
    assert (entry["logger"], entry["message"]) == ("aiormq.connection", "Message %r lost")


def test_a_library_record_keeps_only_its_first_line(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("info")

    logging.getLogger("asyncio").error(f"Task exception was never retrieved\nfuture: {TITLE}")  # noqa: G004 así lo escribe asyncio

    assert last_line(capsys)["message"] == "Task exception was never retrieved"


def test_the_records_go_to_standard_output() -> None:
    configure_logging("info")

    [handler] = logging.getLogger().handlers
    assert isinstance(handler, logging.StreamHandler)
    assert handler.stream is sys.stdout
