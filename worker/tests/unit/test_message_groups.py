"""Lo que hace el worker cuando tiene varios mensajes en la mano."""

from pathlib import Path
from uuid import uuid7

import pytest

from support.events import Json, a_task, an_owner, request_event, task_event
from support.logs import is_reported
from support.scripted_worker import IMPOSSIBLE_TITLE, ScriptedWorker, scripted_worker, wait_between_attempts
from taskflow_worker.application.copy_store import CopyStoreUnavailableError
from taskflow_worker.infrastructure import event_consumer

OWNER = uuid7()


@pytest.fixture
async def worker(tmp_path: Path) -> ScriptedWorker:
    return scripted_worker(tmp_path / "heartbeat")


def a_change(sequence: int, title: str = "Preparar la demo") -> Json:
    return task_event(OWNER, sequence, a_task(title))


async def test_fr_12_changes_that_wait_together_are_saved_in_one_transaction(worker: ScriptedWorker) -> None:
    async with worker.running():
        await worker.is_open()
        for sequence in (1, 2, 3):
            await worker.queue.deliver(a_change(sequence))
        await worker.answers_are("ack", "ack", "ack")

    assert (worker.database.transactions, worker.database.owners) == (1, {OWNER: an_owner(OWNER, 3)})


async def test_only_the_change_that_fails_spends_an_attempt_and_the_next_ones_wait_for_it(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("WARNING")
    monkeypatch.setattr(event_consumer, "_PAUSE_BEFORE_RETRY_SECONDS", 0)
    async with worker.running():
        await worker.is_open()
        for event in (a_change(1), a_change(2, IMPOSSIBLE_TITLE), a_change(3), a_change(4)):
            await worker.queue.deliver(event)
        await worker.answers_are("ack", "reject", "nack", "nack")
        await is_reported(caplog, "could not apply several events together: they go one by one")

    assert worker.database.owners == {OWNER: an_owner(OWNER, 1)}


async def test_a_report_request_is_attended_alone_and_in_its_place(worker: ScriptedWorker) -> None:
    async with worker.running():
        await worker.is_open()
        for event in (a_change(1), a_change(2), request_event(OWNER, 3, uuid7()), a_change(4)):
            await worker.queue.deliver(event)
        await worker.answers_are("ack", "ack", "ack", "ack")

    # Una de los dos primeros cambios, dos del pedido, que antes anota de quién son los archivos, y una del último.
    assert worker.database.transactions == 4
    assert (len(worker.answers.sent), worker.database.owners) == (1, {OWNER: an_owner(OWNER, 4)})


async def test_adr_0003_a_request_that_a_later_change_overtook_is_answered_and_reported(
    worker: ScriptedWorker, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("WARNING")
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(a_change(2))
        await worker.queue.deliver(request_event(OWNER, 1, uuid7()))
        await worker.answers_are("ack", "ack")
        await is_reported(caplog, "a report request arrived after later events: the copy is incomplete")

    assert len(worker.answers.sent) == 1


async def test_a_malformed_message_is_set_aside_without_touching_the_ones_around_it(worker: ScriptedWorker) -> None:
    async with worker.running():
        await worker.is_open()
        for event in (a_change(1), a_change(2) | {"schema": 2}, a_change(2)):
            await worker.queue.deliver(event)
        await worker.answers_are("ack", "reject", "ack")

    assert worker.database.owners == {OWNER: an_owner(OWNER, 2)}


async def test_fr_12_stopping_finishes_everything_in_hand_and_what_arrives_while_leaving(
    worker: ScriptedWorker,
) -> None:
    worker.queue.arrives_while_leaving = a_change(4)
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(request_event(OWNER, 1, uuid7()))
        await worker.queue.deliver(a_change(2))
        await worker.queue.deliver(a_change(3))

    assert worker.queue.answers == ["cancel", "ack", "ack", "ack", "ack"]
    assert worker.database.owners == {OWNER: an_owner(OWNER, 4)}


@pytest.mark.parametrize(
    ("title_in_hand", "title_while_leaving", "left"),
    # Deja de recibir solo después de guardar lo que tenía: antes, el otro worker empezaría con lo que sigue.
    [(IMPOSSIBLE_TITLE, "B", ([], 1)), ("B", IMPOSSIBLE_TITLE, (["cancel"], 2))],
)
async def test_a_change_that_fails_while_stopping_leaves_everything_without_an_answer(
    worker: ScriptedWorker, title_in_hand: str, title_while_leaving: str, left: tuple[list[str], int]
) -> None:
    worker.queue.arrives_while_leaving = a_change(3, title_while_leaving)
    async with worker.running():
        await worker.is_open()
        await worker.queue.deliver(request_event(OWNER, 1, uuid7()))
        await worker.queue.deliver(a_change(2, title_in_hand))

    # Al cerrar la conexión, RabbitMQ los entrega otra vez: los que ya se guardaron se reconocen por su número.
    assert (worker.queue.answers, worker.database.owners[OWNER].last_sequence) == left


async def test_after_ten_minutes_without_progress_every_message_in_hand_is_given_back(
    worker: ScriptedWorker, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    wait_between_attempts(monkeypatch, 0)
    async with worker.running():
        await worker.is_open()
        worker.database.failure = CopyStoreUnavailableError()
        await worker.queue.deliver(a_change(1))
        await worker.queue.deliver(a_change(2))
        await is_reported(caplog, "could not apply several events together: they go one by one")
        worker.clock.now += 600
        await worker.answers_are("cancel", "nack", "nack")

    assert worker.database.owners == {}
