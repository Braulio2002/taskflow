import json
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid7

import pytest
from aio_pika import DeliveryMode

from support.answers import CONTRACT
from support.events import CONTRACTS, a_completed_task, a_task, an_event
from support.reports import CALCULATED_AT, REPORT, a_report, a_request
from taskflow_worker.application.answers import Answer, ReportFailed, ReportGenerated, SnapshotRequested
from taskflow_worker.domain.event import Event
from taskflow_worker.infrastructure.answer_message import to_message

EXAMPLES = sorted((CONTRACTS / "events" / "examples" / "worker-to-api").glob("*.json"))
REQUEST = Event(
    id=UUID("01980f4e-5c00-7a10-8000-000000000025"),
    correlation_id=UUID("7f3a91c2-4d1e-4b7a-9c55-0a1b2c3d4e01"),
    owner_id=UUID("01980f4e-5c00-7a10-8000-000000000001"),
    sequence=25,
    change=a_request(),
)

GENERATED = ReportGenerated(
    REPORT,
    CALCULATED_AT,
    a_report(*[a_completed_task(timedelta(seconds=n), "ñ" * 200) for n in range(25)], a_task()).figures,
)
WITHOUT_TASKS = ReportGenerated(REPORT, CALCULATED_AT, a_report().figures)
ANSWERS: dict[str, Answer] = {
    "generated": GENERATED,
    "without tasks": WITHOUT_TASKS,
    "failed": ReportFailed(REPORT, OSError("disk full")),
    "snapshot requested": SnapshotRequested(REPORT),
}


def body_of(answer: Answer, request: Event = REQUEST) -> dict[str, object]:
    body = json.loads(to_message(request, answer, CALCULATED_AT).body)
    assert isinstance(body, dict)
    return body


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda path: path.stem)
def test_the_contract_examples_follow_the_schema(example: Path) -> None:
    CONTRACT.validate(json.loads(example.read_text(encoding="utf-8")))


@pytest.mark.parametrize("answer", ANSWERS.values(), ids=ANSWERS)
def test_every_answer_follows_the_contract(answer: Answer) -> None:
    CONTRACT.validate(body_of(answer))


def test_fr_14_a_generated_report_says_what_the_screen_shows() -> None:
    task = a_completed_task(timedelta(hours=26), "Preparar la demo")

    body = body_of(ReportGenerated(REPORT, CALCULATED_AT, a_report(task, a_task()).figures))

    assert (body["type"], body["data"]) == (
        "report.generated",
        {
            "reportId": str(REPORT),
            "requestSequence": 25,
            "calculatedAt": "2026-12-28T21:42:07.512Z",
            "counts": {"pending": 1, "inProgress": 0, "completed": 1},
            "averageResolutionSeconds": 93_600,
            "slowest": [{"taskId": str(task.task_id), "title": "Preparar la demo", "resolutionSeconds": 93_600}],
        },
    )


def test_a_failure_never_says_its_cause_to_the_api() -> None:
    assert body_of(ANSWERS["failed"])["data"] == {
        "reportId": str(REPORT),
        "requestSequence": 25,
        "code": "GENERATION_FAILED",
    }


def test_an_answer_says_which_request_caused_it() -> None:
    body = body_of(SnapshotRequested(REPORT))

    assert (body["ownerId"], body["correlationId"], body["causationId"]) == (
        str(REQUEST.owner_id),
        str(REQUEST.correlation_id),
        str(REQUEST.id),
    )


def test_a_repeated_answer_has_the_same_identifier() -> None:
    another_request = an_event(uuid7(), 25, a_request())

    first, repeated, other_type, other_request = (
        body_of(answer, request)["id"]
        for answer, request in (
            (WITHOUT_TASKS, REQUEST),
            (WITHOUT_TASKS, REQUEST),
            (SnapshotRequested(REPORT), REQUEST),
            (WITHOUT_TASKS, another_request),
        )
    )

    assert first == repeated
    assert len({first, other_type, other_request}) == 3


def test_the_message_survives_a_restart_and_can_be_followed() -> None:
    message = to_message(REQUEST, SnapshotRequested(REPORT), CALCULATED_AT)

    assert (message.delivery_mode, message.type, message.correlation_id, message.message_id) == (
        DeliveryMode.PERSISTENT,
        "snapshot.requested",
        str(REQUEST.correlation_id),
        body_of(SnapshotRequested(REPORT))["id"],
    )
