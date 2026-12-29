import os
import time
from pathlib import Path

import pytest

from taskflow_worker import healthcheck
from taskflow_worker.infrastructure.heartbeat import Heartbeat


@pytest.fixture
def file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    file = tmp_path / "heartbeat"
    monkeypatch.setattr(healthcheck, "Heartbeat", lambda: Heartbeat(file))
    return file


def test_a_worker_that_never_consumed_is_not_healthy(file: Path) -> None:
    assert (file.exists(), healthcheck.main()) == (False, 1)


def test_a_worker_that_advances_is_healthy(file: Path) -> None:
    Heartbeat(file).beat()

    assert healthcheck.main() == 0


@pytest.mark.parametrize(("age", "exit_code"), [(14, 0), (16, 1)])
def test_a_worker_that_stopped_advancing_is_not_healthy(file: Path, age: int, exit_code: int) -> None:
    Heartbeat(file).beat()
    os.utime(file, (time.time() - age,) * 2)

    assert healthcheck.main() == exit_code
