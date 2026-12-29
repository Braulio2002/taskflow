import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid7

import pytest

from support.events import CONTRACTS, CREATED_AT, a_completed_task, a_task
from support.reports import a_report
from taskflow_worker.domain.report import Figures, SlowTask
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus

CASES = json.loads((CONTRACTS / "rules" / "average-resolution.json").read_text(encoding="utf-8"))["cases"]


def taking(milliseconds: int, title: str = "Preparar la demo") -> TaskCopy:
    return a_completed_task(timedelta(milliseconds=milliseconds), title)


def titles(tasks: tuple[TaskCopy, ...]) -> list[str]:
    return [task.title for task in tasks]


@pytest.mark.parametrize(
    ("resolutions_ms", "average_seconds"),
    [(case["resolutionsMs"], case["averageSeconds"]) for case in CASES],
    ids=[case["name"] for case in CASES],
)
def test_br_08_the_average_is_the_same_as_in_the_api(resolutions_ms: list[int], average_seconds: int | None) -> None:
    figures = Figures.of([taking(milliseconds) for milliseconds in resolutions_ms])

    assert figures.average_resolution_seconds == average_seconds


def test_br_08_each_date_loses_its_microseconds_before_subtracting() -> None:
    created = datetime(2026, 12, 28, 14, 0, 0, 999, UTC)
    completed = datetime(2026, 12, 28, 14, 0, 1, 0, UTC)

    # Son 999.001 ms, pero la API solo ve 14:00:00.000 y 14:00:01.000.
    assert TaskCopy(uuid7(), "Preparar la demo", TaskStatus.COMPLETED, created, completed).resolution_ms == 1000


def test_an_open_task_has_no_resolution_time() -> None:
    assert a_task().resolution_ms is None


def test_fr_14_it_counts_the_tasks_of_each_status() -> None:
    in_progress = a_task(status=TaskStatus.IN_PROGRESS)

    figures = Figures.of([a_task(), in_progress, in_progress, taking(1), taking(1), taking(1)])

    assert (figures.pending, figures.in_progress, figures.completed) == (1, 2, 3)


def test_fr_14_open_tasks_do_not_change_the_average() -> None:
    assert Figures.of([a_task(), taking(5000)]).average_resolution_seconds == 5


def test_br_05_it_shows_the_twenty_slowest_from_longest_to_shortest() -> None:
    tasks = [taking(seconds * 1000 + 999, f"{seconds} s") for seconds in range(1, 26)]

    slowest = Figures.of([a_task(), *tasks]).slowest

    assert [(task.title, task.resolution_seconds) for task in slowest] == [
        (f"{seconds} s", seconds) for seconds in range(25, 5, -1)
    ]


def test_br_05_with_the_same_time_the_oldest_task_goes_first() -> None:
    newer, older = (
        TaskCopy(uuid7(), title, TaskStatus.COMPLETED, created, created + timedelta(hours=1))
        for title, created in (("newer", CREATED_AT + timedelta(days=1)), ("older", CREATED_AT))
    )

    assert [task.title for task in Figures.of([newer, older]).slowest] == ["older", "newer"]


def test_br_05_with_the_same_time_and_date_the_order_does_not_depend_on_how_they_were_read() -> None:
    first, second = UUID(int=1), UUID(int=2)
    tasks = [TaskCopy(task_id, "A", TaskStatus.COMPLETED, CREATED_AT, CREATED_AT) for task_id in (second, first)]

    expected = (SlowTask(first, "A", 0), SlowTask(second, "A", 0))
    assert (Figures.of(tasks).slowest, Figures.of(tasks[::-1]).slowest) == (expected, expected)


def test_the_tasks_follow_the_order_of_the_web() -> None:
    def task(title: str, status: TaskStatus, day: int) -> TaskCopy:
        created = CREATED_AT + timedelta(days=day)
        return TaskCopy(uuid7(), title, status, created, created if status is TaskStatus.COMPLETED else None)

    report = a_report(
        task("completed", TaskStatus.COMPLETED, 9),
        task("old pending", TaskStatus.PENDING, 1),
        task("in progress", TaskStatus.IN_PROGRESS, 5),
        task("new pending", TaskStatus.PENDING, 2),
    )

    assert titles(report.tasks) == ["new pending", "old pending", "in progress", "completed"]


def test_tasks_created_at_the_same_time_are_ordered_like_in_the_web() -> None:
    report = a_report(a_task("first", UUID(int=1)), a_task("second", UUID(int=2)))

    assert titles(report.tasks) == ["second", "first"]


def test_a_report_without_tasks_is_a_valid_report() -> None:
    assert a_report().figures == Figures(0, 0, 0, average_resolution_seconds=None, slowest=())
