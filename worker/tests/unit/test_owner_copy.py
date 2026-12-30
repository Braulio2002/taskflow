from functools import partial
from uuid import uuid7

import pytest

from support.events import a_task, an_event, an_owner
from support.reports import a_request
from taskflow_worker.domain.event import AccountDeleted, Change, SnapshotPart, TaskDeleted, TaskSaved, UnknownChange
from taskflow_worker.domain.owner_copy import Outcome, OwnerCopy

OWNER = uuid7()
A_CHANGE = TaskDeleted(uuid7())

a_copy = partial(an_owner, OWNER)


def test_the_next_number_moves_the_copy_forward() -> None:
    assert a_copy(4).receive(an_event(OWNER, 5, A_CHANGE)) == (Outcome.APPLIED, a_copy(5))


@pytest.mark.parametrize("sequence", [1, 4, 5])
def test_a_number_already_seen_changes_nothing(sequence: int) -> None:
    copy = a_copy(5)

    assert copy.receive(an_event(OWNER, sequence, A_CHANGE)) == (Outcome.ALREADY_APPLIED, copy)


@pytest.mark.parametrize("sequence", [7, 100])
def test_a_skipped_number_marks_the_copy_as_incomplete(sequence: int) -> None:
    outcome, copy = a_copy(5).receive(an_event(OWNER, sequence, A_CHANGE))

    assert (outcome, copy) == (Outcome.GAP, a_copy(sequence, is_complete=False))


def test_a_skipped_number_discards_the_snapshot_that_was_arriving() -> None:
    receiving = a_copy(5, is_complete=False, snapshot=3)

    _, copy = receiving.receive(an_event(OWNER, 7, A_CHANGE))

    assert copy.snapshot_first_sequence is None


def test_the_next_number_keeps_the_snapshot_that_is_arriving() -> None:
    receiving = a_copy(5, is_complete=False, snapshot=3)

    outcome, copy = receiving.receive(an_event(OWNER, 6, A_CHANGE))

    assert (outcome, copy) == (Outcome.APPLIED, a_copy(6, is_complete=False, snapshot=3))


def test_the_first_number_of_someone_new_leaves_no_gap() -> None:
    assert a_copy(0).receive(an_event(OWNER, 1, TaskSaved(a_task()))) == (Outcome.APPLIED, a_copy(1))


@pytest.mark.parametrize("sequence", [6, 9])
def test_an_unknown_change_counts_as_a_missing_one(sequence: int) -> None:
    outcome, copy = a_copy(5).receive(an_event(OWNER, sequence, UnknownChange()))

    assert (outcome, copy) == (Outcome.UNKNOWN_CHANGE, a_copy(sequence, is_complete=False))


@pytest.mark.parametrize("change", [UnknownChange(), AccountDeleted()])
def test_a_repeated_number_is_ignored_whatever_it_brings(change: Change) -> None:
    copy = a_copy(5)

    assert copy.receive(an_event(OWNER, 5, change)) == (Outcome.ALREADY_APPLIED, copy)


@pytest.mark.parametrize("sequence", [1, 5])
def test_a_request_that_later_events_overtook_is_still_waiting(sequence: int) -> None:
    copy = a_copy(5, is_complete=False)

    assert copy.receive(an_event(OWNER, sequence, a_request())) == (Outcome.LATE_REQUEST, copy)


def test_a_request_repeated_over_a_complete_copy_was_already_answered() -> None:
    copy = a_copy(5)

    assert copy.receive(an_event(OWNER, 5, a_request())) == (Outcome.ALREADY_APPLIED, copy)


def a_part(part: int, parts: int) -> SnapshotPart:
    return SnapshotPart(part, parts, tasks=())


@pytest.mark.parametrize(
    "copy", [a_copy(5), a_copy(5, is_complete=False), a_copy(5, is_complete=False, snapshot=4)], ids=str
)
@pytest.mark.parametrize("sequence", [6, 9])
def test_the_first_part_starts_a_full_copy_whatever_was_there_before(copy: OwnerCopy, sequence: int) -> None:
    received = copy.receive(an_event(OWNER, sequence, a_part(1, 3)))

    assert received == (Outcome.APPLIED, a_copy(sequence, is_complete=False, snapshot=sequence))


@pytest.mark.parametrize("sequence", [6, 9])
def test_a_full_copy_of_a_single_part_is_complete_at_once(sequence: int) -> None:
    incomplete = a_copy(5, is_complete=False)

    assert incomplete.receive(an_event(OWNER, sequence, a_part(1, 1))) == (Outcome.APPLIED, a_copy(sequence))


def test_a_middle_part_keeps_the_copy_waiting_for_the_rest() -> None:
    receiving = a_copy(6, is_complete=False, snapshot=6)

    received = receiving.receive(an_event(OWNER, 7, a_part(2, 3)))

    assert received == (Outcome.APPLIED, a_copy(7, is_complete=False, snapshot=6))


def test_the_last_part_completes_the_copy() -> None:
    receiving = a_copy(7, is_complete=False, snapshot=6)

    assert receiving.receive(an_event(OWNER, 8, a_part(3, 3))) == (Outcome.APPLIED, a_copy(8))


@pytest.mark.parametrize(
    ("copy", "sequence"),
    [
        # Se perdió la 2: el número de la última todavía cuadra con el de la primera, pero hay un hueco.
        (a_copy(6, is_complete=False, snapshot=6), 8),
        # No llegó la primera.
        (a_copy(7, is_complete=False), 8),
        (a_copy(7), 8),
        # La que estaba llegando es otra.
        (a_copy(7, is_complete=False, snapshot=5), 8),
    ],
    ids=["a lost part", "no first part", "no first part over a complete copy", "a part of another snapshot"],
)
def test_the_last_part_never_completes_a_copy_that_misses_something(copy: OwnerCopy, sequence: int) -> None:
    received = copy.receive(an_event(OWNER, sequence, a_part(3, 3)))

    assert received == (Outcome.GAP, a_copy(sequence, is_complete=False))


def test_a_repeated_part_changes_nothing() -> None:
    receiving = a_copy(7, is_complete=False, snapshot=6)

    assert receiving.receive(an_event(OWNER, 6, a_part(1, 3))) == (Outcome.ALREADY_APPLIED, receiving)
