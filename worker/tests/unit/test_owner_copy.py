from functools import partial
from uuid import uuid7

import pytest

from support.events import a_task, an_owner
from taskflow_worker.domain.event import AccountDeleted, Change, Event, TaskDeleted, TaskSaved, UnknownChange
from taskflow_worker.domain.owner_copy import Outcome

OWNER = uuid7()
A_CHANGE = TaskDeleted(uuid7())

a_copy = partial(an_owner, OWNER)


def test_the_next_number_moves_the_copy_forward() -> None:
    assert a_copy(4).receive(Event(OWNER, 5, A_CHANGE)) == (Outcome.APPLIED, a_copy(5))


@pytest.mark.parametrize("sequence", [1, 4, 5])
def test_a_number_already_seen_changes_nothing(sequence: int) -> None:
    copy = a_copy(5)

    assert copy.receive(Event(OWNER, sequence, A_CHANGE)) == (Outcome.ALREADY_APPLIED, copy)


@pytest.mark.parametrize("sequence", [7, 100])
def test_a_skipped_number_marks_the_copy_as_incomplete(sequence: int) -> None:
    outcome, copy = a_copy(5).receive(Event(OWNER, sequence, A_CHANGE))

    assert (outcome, copy) == (Outcome.GAP, a_copy(sequence, is_complete=False))


def test_a_skipped_number_discards_the_snapshot_that_was_arriving() -> None:
    receiving = a_copy(5, is_complete=False, snapshot=3)

    _, copy = receiving.receive(Event(OWNER, 7, A_CHANGE))

    assert copy.snapshot_first_sequence is None


def test_the_next_number_keeps_the_snapshot_that_is_arriving() -> None:
    receiving = a_copy(5, is_complete=False, snapshot=3)

    outcome, copy = receiving.receive(Event(OWNER, 6, A_CHANGE))

    assert (outcome, copy) == (Outcome.APPLIED, a_copy(6, is_complete=False, snapshot=3))


def test_the_first_number_of_someone_new_leaves_no_gap() -> None:
    assert a_copy(0).receive(Event(OWNER, 1, TaskSaved(a_task()))) == (Outcome.APPLIED, a_copy(1))


@pytest.mark.parametrize("sequence", [6, 9])
def test_an_unknown_change_counts_as_a_missing_one(sequence: int) -> None:
    outcome, copy = a_copy(5).receive(Event(OWNER, sequence, UnknownChange()))

    assert (outcome, copy) == (Outcome.UNKNOWN_CHANGE, a_copy(sequence, is_complete=False))


@pytest.mark.parametrize("change", [UnknownChange(), AccountDeleted()])
def test_a_repeated_number_is_ignored_whatever_it_brings(change: Change) -> None:
    copy = a_copy(5)

    assert copy.receive(Event(OWNER, 5, change)) == (Outcome.ALREADY_APPLIED, copy)
