import csv
import io
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from hypothesis import given
from hypothesis import strategies as st

from support.events import CREATED_AT, a_completed_task, a_task
from support.reports import a_report
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.csv_format import CsvFormat

FORMULA_STARTS = "=+-@\t\r\n\uff1d\uff0b\uff0d\uff20"
WINTER = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)
SUMMER = datetime(2026, 7, 15, 12, 0, tzinfo=UTC)

# Al azar casi nunca saldría un título peligroso: la mitad empieza con algo que Excel podría ejecutar.
risky_titles = st.builds(str.__add__, st.text(alphabet=f"{FORMULA_STARTS} \u00a0'\";"), st.text())
titles = st.one_of(st.text(), risky_titles).filter(bool)


def rows_of(*tasks: TaskCopy, time_zone: str = "America/Lima") -> list[list[str]]:
    """Las filas como las lee otro programa, sin la cabecera."""
    content = CsvFormat().render(a_report(*tasks, time_zone=ZoneInfo(time_zone))).decode("utf-8-sig")
    return list(csv.reader(io.StringIO(content, newline=""), delimiter=";"))[1:]


def test_fr_17_the_file_opens_in_columns_and_with_accents_in_excel() -> None:
    pending = a_task('Revisar el "costo" del envío; urgente')
    in_progress = a_task("Año nuevo 🎆", status=TaskStatus.IN_PROGRESS)
    completed = a_completed_task(timedelta(hours=1, minutes=2, seconds=59), "Señalización")

    content = CsvFormat().render(a_report(completed, in_progress, pending))

    assert (
        content
        == b"\xef\xbb\xbf"
        + (
            '"Tarea";"Estado";"Creada";"Completada";"Tardó (minutos)"\r\n'
            '"Revisar el ""costo"" del envío; urgente";"Pendiente";"2026-12-28 09:00:07";"";""\r\n'
            '"Año nuevo 🎆";"En curso";"2026-12-28 09:00:07";"";""\r\n'
            '"Señalización";"Completada";"2026-12-28 09:00:07";"2026-12-28 10:03:06";"62"\r\n'
        ).encode()
    )


def test_a_report_without_tasks_only_has_the_header() -> None:
    header = '"Tarea";"Estado";"Creada";"Completada";"Tardó (minutos)"\r\n'

    assert CsvFormat().render(a_report()) == b"\xef\xbb\xbf" + header.encode()


@pytest.mark.parametrize(
    ("resolution", "minutes"),
    [(timedelta(0), "0"), (timedelta(seconds=59, milliseconds=999), "0"), (timedelta(days=1, hours=2), "1560")],
)
def test_the_minutes_are_whole_and_rounded_down(resolution: timedelta, minutes: str) -> None:
    [[*_, shown]] = rows_of(a_completed_task(resolution))

    assert shown == minutes


@pytest.mark.parametrize(
    ("time_zone", "in_winter", "in_summer"),
    [
        ("America/Lima", "2026-01-15 07:00:00", "2026-07-15 07:00:00"),
        # Con horario de verano, y con un desfase que no es de horas enteras.
        ("America/New_York", "2026-01-15 07:00:00", "2026-07-15 08:00:00"),
        ("Asia/Kolkata", "2026-01-15 17:30:00", "2026-07-15 17:30:00"),
    ],
)
def test_the_dates_are_in_the_time_zone_of_who_asked(time_zone: str, in_winter: str, in_summer: str) -> None:
    tasks = [TaskCopy(a_task().task_id, "A", TaskStatus.PENDING, created, None) for created in (WINTER, SUMMER)]

    rows = rows_of(*tasks, time_zone=time_zone)

    assert [created for _, _, created, _, _ in rows] == [in_summer, in_winter]


@pytest.mark.parametrize("start", [*FORMULA_STARTS, " =", "\u00a0@", " \t+", "\n\n-"])
def test_fr_17_a_title_that_looks_like_a_formula_stays_as_text(start: str) -> None:
    [[title, *_]] = rows_of(a_task(f"{start}1+1"))

    assert title == f"'{start}1+1"


@pytest.mark.parametrize("title", ["Pagar 1+1", "a=b", "'=1+1", "2 - 1", "¿=?"])
def test_a_title_that_is_not_a_formula_does_not_change(title: str) -> None:
    [[shown, *_]] = rows_of(a_task(title))

    assert shown == title


@given(written=st.lists(titles, max_size=5))
def test_fr_17_no_title_can_start_a_formula_and_none_is_lost(written: list[str]) -> None:
    tasks = [
        TaskCopy(a_task().task_id, title, TaskStatus.PENDING, CREATED_AT - timedelta(days=day), None)
        for day, title in enumerate(written)
    ]

    rows = rows_of(*tasks)

    assert not [cell for row in rows for cell in row if cell.lstrip(" \u00a0").startswith(tuple(FORMULA_STARTS))]
    assert [
        row[0] if row[0] == title else row[0].removeprefix("'") for row, title in zip(rows, written, strict=True)
    ] == written
