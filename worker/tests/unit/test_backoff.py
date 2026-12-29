import pytest

from taskflow_worker.infrastructure.backoff import Backoff


@pytest.mark.parametrize(("failures", "longest"), [(0, 0.2), (1, 0.4), (4, 3.2), (5, 5.0), (6, 5.0), (100_000, 5.0)])
def test_the_wait_doubles_up_to_a_limit(failures: int, longest: float) -> None:
    backoff = Backoff()
    backoff.failures = failures

    assert longest / 2 <= backoff.next() <= longest


def test_two_workers_do_not_wait_the_same() -> None:
    assert len({Backoff().next() for _ in range(10)}) > 1


def test_each_wait_counts_as_a_failure_until_it_is_reset() -> None:
    backoff = Backoff()
    backoff.next()
    backoff.next()
    counted = backoff.failures

    backoff.reset()

    assert (counted, backoff.failures) == (2, 0)
