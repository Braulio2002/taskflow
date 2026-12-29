from datetime import UTC, datetime
from uuid import uuid7

import pytest

from support.events import CREATED_AT, a_task
from taskflow_worker.domain.task_copy import InconsistentCompletionError, TaskCopy, TaskStatus


def test_a_completed_task_keeps_when_it_was_completed() -> None:
    task = TaskCopy(uuid7(), "Preparar la demo", TaskStatus.COMPLETED, CREATED_AT, CREATED_AT)

    assert task.completed_at == CREATED_AT


def test_a_completed_task_without_its_date_cannot_exist() -> None:
    with pytest.raises(InconsistentCompletionError):
        TaskCopy(uuid7(), "Preparar la demo", TaskStatus.COMPLETED, CREATED_AT, None)


@pytest.mark.parametrize("status", [TaskStatus.PENDING, TaskStatus.IN_PROGRESS])
def test_an_open_task_with_a_completion_date_cannot_exist(status: TaskStatus) -> None:
    with pytest.raises(InconsistentCompletionError):
        TaskCopy(uuid7(), "Preparar la demo", status, CREATED_AT, CREATED_AT)


def test_br_08_each_date_loses_its_microseconds_before_subtracting() -> None:
    created = datetime(2026, 12, 28, 14, 0, 0, 999, UTC)
    completed = datetime(2026, 12, 28, 14, 0, 1, 0, UTC)

    # Son 999.001 ms, pero la API solo ve 14:00:00.000 y 14:00:01.000.
    assert TaskCopy(uuid7(), "Preparar la demo", TaskStatus.COMPLETED, created, completed).resolution_ms == 1000


def test_an_open_task_has_no_resolution_time() -> None:
    assert a_task().resolution_ms is None
