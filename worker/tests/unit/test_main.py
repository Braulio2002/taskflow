import json
import os
import signal
import subprocess
import sys
from pathlib import Path

import pytest

from taskflow_worker import __main__ as worker
from taskflow_worker import dead_letters
from taskflow_worker.infrastructure.event_consumer import EventConsumer
from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError

pytestmark = pytest.mark.usefixtures("logging_as_it_was")


@pytest.fixture
def valid_environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("postgres_password", "rabbitmq_password"):
        (tmp_path / name).write_text("k" * 32, encoding="utf-8")
    monkeypatch.setenv("SECRETS_DIRECTORY", str(tmp_path))
    monkeypatch.setenv("REPORTS_DIRECTORY", str(tmp_path))


def lines(output: str) -> list[dict[str, object]]:
    return [json.loads(line) for line in output.splitlines()]


@pytest.mark.parametrize("module", ["taskflow_worker", "taskflow_worker.dead_letters"])
def test_an_invalid_configuration_is_explained_before_leaving(module: str, tmp_path: Path) -> None:
    result = subprocess.run(  # noqa: S603 el comando es de esta prueba
        [sys.executable, "-m", module],
        env=os.environ | {"SECRETS_DIRECTORY": str(tmp_path)},
        capture_output=True,
        text=True,
        check=False,
    )

    [line] = lines(result.stdout)
    assert (result.returncode, line["message"], line["service"]) == (1, "invalid configuration", "worker")
    assert "_password: FileNotFoundError" in str(line["problems"])


@pytest.mark.usefixtures("valid_environment")
def test_an_unexpected_failure_is_logged_without_its_text(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def fail(*_: object) -> None:
        raise RuntimeError("Preparar la demo")

    monkeypatch.setattr(worker, "run", fail)

    exit_code = worker.main()

    output = capsys.readouterr().out
    [line] = lines(output)
    assert (exit_code, line["message"], line["reason"]) == (1, "unexpected failure", "RuntimeError")
    assert "Preparar la demo" not in output


@pytest.mark.usefixtures("valid_environment")
def test_a_requested_stop_is_a_success(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    async def stop_at_once(*_: object) -> None:
        return

    monkeypatch.setattr(worker, "run", stop_at_once)

    assert (worker.main(), lines(capsys.readouterr().out)[0]["message"]) == (0, "stopped")


@pytest.mark.usefixtures("valid_environment", "signals_as_they_were")
def test_a_signal_that_arrives_while_leaving_is_harmless(monkeypatch: pytest.MonkeyPatch) -> None:
    async def stop_at_once(_: EventConsumer) -> None:
        return

    monkeypatch.setattr(EventConsumer, "run", stop_at_once)
    exit_code = worker.main()

    signal.raise_signal(signal.SIGTERM)

    assert exit_code == 0


@pytest.mark.usefixtures("valid_environment")
@pytest.mark.parametrize("error", [RabbitMqUnavailableError(), KeyError("Preparar la demo")])
def test_dead_letters_that_cannot_be_read_are_reported_without_the_text_of_the_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], error: Exception
) -> None:
    async def fail(*_: object) -> None:
        raise error

    monkeypatch.setattr(dead_letters, "show_dead_letters", fail)

    exit_code = dead_letters.main()

    [line] = lines(capsys.readouterr().out)
    assert (exit_code, line["message"], line["reason"]) == (1, "could not read the dead letters", type(error).__name__)
