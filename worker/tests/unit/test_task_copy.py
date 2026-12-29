from uuid import uuid7

import pytest

from support.events import CREATED_AT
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
