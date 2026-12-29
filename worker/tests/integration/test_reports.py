import asyncio
import json
import os
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid7

import pytest

from support.events import a_task, an_owner, envelope, request_event, snapshot_event, task_event
from support.logs import is_reported, reports
from support.system import Copy, System

NOT_CONFIRMED = "RabbitMQ did not confirm an answer"
NO_FOLDER = "the reports folder is not available"


async def ask(system: System, owner_id: UUID, sequence: int) -> UUID:
    report_id = uuid7()
    await system.queues.publish(request_event(owner_id, sequence, report_id))
    return report_id


def names_in(folder: Path) -> list[str]:
    return sorted(path.name for path in folder.iterdir())


def files_of(report_id: UUID) -> list[str]:
    return [f"{report_id}.csv", f"{report_id}.json"]


def leave_a_file(file: Path, date: datetime) -> None:
    file.touch()
    os.utime(file, (date.timestamp(), date.timestamp()))


async def test_fr_14_a_request_is_answered_with_the_report_of_the_copy(system: System) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        report_id = await ask(system, owner_id, 2)
        answer = await system.next_answer()
        await system.reaches(owner_id, 2)

    assert (answer["type"], names_in(system.reports)) == ("report.generated", files_of(report_id))
    exported = json.loads((system.reports / f"{report_id}.json").read_bytes())
    assert (exported["summary"]["pending"], [task["title"] for task in exported["tasks"]]) == (1, ["A"])
    assert await system.reports_of(owner_id) == [report_id]


async def test_fr_14_someone_without_tasks_can_start_with_a_request(system: System) -> None:
    owner_id = uuid7()
    async with system.worker():
        report_id = await ask(system, owner_id, 1)
        answer = await system.next_answer()
        await system.reaches(owner_id, 1)

    assert (answer["type"], names_in(system.reports)) == ("report.generated", files_of(report_id))


async def test_fr_12_a_copy_with_a_gap_is_rebuilt_before_its_report(system: System) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        # Los números 2 a 4 se perdieron.
        report_id = await ask(system, owner_id, 5)
        asked = await system.next_answer()
        await system.queues.publish(
            snapshot_event(owner_id, 6, [a_task("B"), a_task("C")], part=(1, 2)),
            snapshot_event(owner_id, 7, [a_task("D")], part=(2, 2)),
            request_event(owner_id, 8, report_id),
        )
        generated = await system.next_answer()
        await system.reaches(owner_id, 8)

    assert (asked["type"], asked["data"]) == (
        "snapshot.requested",
        {"reportId": str(report_id), "requestSequence": 5},
    )
    assert generated["type"] == "report.generated"
    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 8), ["B", "C", "D"])


async def test_a_report_that_cannot_be_written_is_answered_at_once(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        system.reports.rmdir()
        await ask(system, owner_id, 2)
        answer = await system.next_answer()
        await system.reaches(owner_id, 2)

    [failure] = reports(caplog, "could not generate the report")
    assert (answer["type"], failure["ownerId"], failure["levelname"]) == ("report.failed", owner_id, "ERROR")


async def test_an_answer_that_no_queue_receives_is_sent_again(system: System, caplog: pytest.LogCaptureFixture) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.queues.without_anyone_for_the_answers():
            report_id = await ask(system, owner_id, 2)
            await is_reported(caplog, NOT_CONFIRMED)
            during_the_outage = await system.copy_of(owner_id)
        answer = await system.next_answer()
        await system.reaches(owner_id, 2)

    assert (during_the_outage.owner, answer["type"]) == (an_owner(owner_id, 1), "report.generated")
    assert names_in(system.reports) == files_of(report_id)
    assert reports(caplog, "no queue receives the answers: check the bindings of RabbitMQ")


async def test_a_request_survives_losing_rabbitmq_before_the_answer(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding(owner_id):
            report_id = await ask(system, owner_id, 2)
            await system.is_blocked()
            system.rabbitmq_link.cut()
        await is_reported(caplog, NOT_CONFIRMED)
        system.rabbitmq_link.restore()
        answer = await system.next_answer()
        await system.reaches(owner_id, 2)

    assert (answer["type"], names_in(system.reports)) == ("report.generated", files_of(report_id))


async def test_losing_the_database_after_answering_repeats_the_same_answer(system: System) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding_the_number():
            await ask(system, owner_id, 2)
            first = await system.next_answer()
            await system.is_blocked()
            system.database_link.cut()
        system.database_link.restore()
        repeated = await system.next_answer()
        await system.reaches(owner_id, 2)

    assert (repeated["id"], repeated["data"]) == (first["id"], first["data"])


async def test_the_files_of_a_deleted_account_are_deleted(system: System) -> None:
    async with system.worker():
        leaving, staying = await system.someone_with_a_task(), await system.someone_with_a_task()
        await ask(system, leaving, 2)
        kept = await ask(system, staying, 2)
        await system.reaches(staying, 2)
        written = len(names_in(system.reports))
        await system.queues.publish(envelope("account.deleted", {}, owner_id=leaving, sequence=3))
        await system.reaches(leaving, 3)

    assert (written, names_in(system.reports), await system.reports_of(leaving)) == (4, files_of(kept), [])


async def test_an_account_is_deleted_when_the_folder_of_its_files_comes_back(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        await ask(system, owner_id, 2)
        await system.reaches(owner_id, 2)
        away = system.reports.rename(system.folder / "away")
        await system.queues.publish(envelope("account.deleted", {}, owner_id=owner_id, sequence=3))
        # Más fallos que intentos tiene un mensaje: ninguno se gasta, y la cuenta no acaba en la cola de muertos.
        await is_reported(caplog, NO_FOLDER, times=4)
        away.rename(system.reports)
        await system.reaches(owner_id, 3)

    assert (await system.copy_of(owner_id), names_in(system.reports)) == (Copy(an_owner(owner_id, 3), []), [])


async def test_the_files_of_an_unfinished_request_already_have_an_owner(system: System) -> None:
    async with system.worker():
        owner_id = await system.someone_with_a_task()
        async with system.holding_the_number():
            report_id = await ask(system, owner_id, 2)
            await system.next_answer()
            registered = await system.reports_of(owner_id)
        await system.reaches(owner_id, 2)

    assert registered == [report_id]


async def test_a_worker_deletes_the_old_reports_even_without_the_queue(
    system: System, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    now, owner_id, old, recent = datetime.now(UTC), uuid7(), uuid7(), uuid7()
    await system.database.execute("INSERT INTO owners (id, updated_at) VALUES ($1, now())", owner_id)
    for report_id, date in ((old, now - timedelta(days=31)), (recent, now)):
        await system.database.execute("INSERT INTO report_files VALUES ($1, $2, $3)", report_id, owner_id, date)
        for name in files_of(report_id):
            leave_a_file(system.reports / name, date)
    system.rabbitmq_link.cut()

    async with system.worker():
        await is_reported(caplog, "old reports deleted")

    assert (names_in(system.reports), await system.reports_of(owner_id)) == (files_of(recent), [recent])


async def test_a_large_report_does_not_stop_the_heartbeats_of_the_worker(system: System) -> None:
    pauses: list[float] = []

    async def measure_pauses() -> None:
        while True:
            before = time.monotonic()
            await asyncio.sleep(0.01)
            pauses.append(time.monotonic() - before)

    async with system.worker():
        owner_id = await system.someone_with_a_task()
        await system.add_tasks(owner_id, 10_000)
        measuring = asyncio.create_task(measure_pauses())
        await ask(system, owner_id, 2)
        await system.next_answer()
        measuring.cancel()

    # RabbitMQ da por muerta a la conexión que calla 20 segundos: un segundo deja mucho margen.
    assert max(pauses) < 1


async def test_fr_14_each_report_has_the_tasks_of_its_moment(system: System) -> None:
    owner_id, task = uuid7(), a_task("A")
    async with system.worker():
        await system.queues.publish(task_event(owner_id, 1, task))
        first = await ask(system, owner_id, 2)
        await system.queues.publish(
            envelope("task.deleted", {"taskId": str(task.task_id)}, owner_id=owner_id, sequence=3)
        )
        second = await ask(system, owner_id, 4)
        await system.reaches(owner_id, 4)

    tasks = [json.loads((system.reports / f"{report}.json").read_bytes())["tasks"] for report in (first, second)]
    assert [len(found) for found in tasks] == [1, 0]
