import json
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid7

import pytest
from jsonschema import Draft202012Validator, FormatChecker

from support.events import (
    CONTRACTS,
    Json,
    a_task,
    encode,
    envelope,
    request_event,
    snapshot_event,
    task_event,
)
from taskflow_worker.domain.event import (
    AccountDeleted,
    ReportRequested,
    SnapshotPart,
    TaskDeleted,
    TaskSaved,
    UnknownChange,
)
from taskflow_worker.domain.task_copy import TaskCopy, TaskStatus
from taskflow_worker.infrastructure.event_parser import MalformedEventError, parse_event

OWNER = UUID("01980f4e-5c00-7a10-8000-000000000001")
TASK = UUID("01980f4e-5c00-7a10-8000-00000000000a")
VALIDATOR = Draft202012Validator(
    json.loads((CONTRACTS / "events" / "api-to-worker.schema.json").read_text(encoding="utf-8")),
    format_checker=FormatChecker(),
)
EXAMPLES = sorted((CONTRACTS / "events" / "examples" / "api-to-worker").glob("*.json"))
TITLE = "Un título que no puede salir de aquí"


def a_date(minute: int) -> datetime:
    return datetime(2026, 12, 28, 14, minute, 7, 250_000, UTC)


def an_event() -> Json:
    return task_event(uuid7(), 1, a_task(TITLE))


def with_data(event: Json, **fields: object) -> Json:
    data = event["data"]
    assert isinstance(data, dict)
    return {**event, "data": {**data, **fields}}


def a_raw_task(**fields: object) -> Json:
    data = an_event()["data"]
    assert isinstance(data, dict)
    return {**data["task"], **fields}


def with_task(**fields: object) -> Json:
    return with_data(an_event(), task=a_raw_task(**fields))


def with_part(**fields: object) -> Json:
    return with_data(snapshot_event(OWNER, 1, []), **fields)


def with_request(**fields: object) -> Json:
    return with_data(request_event(OWNER, 1, uuid7()), **fields)


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda path: path.stem)
def test_the_contract_examples_follow_the_schema(example: Path) -> None:
    VALIDATOR.validate(json.loads(example.read_text(encoding="utf-8")))


@pytest.mark.parametrize(
    "event",
    [
        an_event(),
        task_event(OWNER, 2, TaskCopy(TASK, TITLE, TaskStatus.COMPLETED, a_date(0), a_date(42)), "task.edited"),
        envelope("task.deleted", {"taskId": str(TASK)}, owner_id=OWNER, sequence=3),
        envelope("account.deleted", {}, owner_id=OWNER, sequence=4),
        request_event(OWNER, 5, uuid7()),
        snapshot_event(OWNER, 6, [a_task(), a_task()], part=(2, 3)),
    ],
    ids=lambda event: event["type"],
)
def test_the_events_made_for_the_tests_follow_the_schema_too(event: Json) -> None:
    VALIDATOR.validate(event)


def test_the_worker_understands_every_contract_example() -> None:
    created = TaskCopy(TASK, "Avisar cuando falla una factura", TaskStatus.PENDING, a_date(0), None)
    edited = replace(created, title="Avisar al área contable cuando falla una factura 🧾")
    completed = replace(edited, status=TaskStatus.COMPLETED, completed_at=a_date(42))

    events = {example.stem: parse_event(example.read_bytes()).event for example in EXAMPLES}

    assert {event.owner_id for event in events.values()} == {OWNER}
    assert {name: (event.sequence, event.change) for name, event in events.items()} == {
        "task-created": (1, TaskSaved(created)),
        "task-edited": (2, TaskSaved(edited)),
        "task-status-changed": (4, TaskSaved(completed)),
        "task-deleted": (5, TaskDeleted(TASK)),
        "account-deleted": (6, AccountDeleted()),
        "report-requested": (
            25,
            ReportRequested(OWNER, "America/Lima", datetime(2026, 12, 28, 21, 42, 37, tzinfo=UTC)),
        ),
        "snapshot-sent": (26, SnapshotPart(1, 1, (created,))),
    }


def test_the_worker_keeps_what_identifies_an_event() -> None:
    received = parse_event(
        (CONTRACTS / "events" / "examples" / "api-to-worker" / "task-status-changed.json").read_bytes()
    )

    assert (received.event.id, received.type, received.event.correlation_id) == (
        UUID("01980f4e-5c00-7a10-8000-000000000104"),
        "task.status-changed",
        UUID("7f3a91c2-4d1e-4b7a-9c55-0a1b2c3d4e04"),
    )


def test_a_type_that_the_worker_does_not_know_is_an_unknown_change() -> None:
    received = parse_event(encode(envelope("task.archived", {"anything": [1, 2]}, owner_id=OWNER, sequence=1)))

    assert received.event.change == UnknownChange()


def test_the_longest_title_of_the_contract_is_valid() -> None:
    assert isinstance(parse_event(encode(with_task(title="x" * 200))).event.change, TaskSaved)


def test_the_largest_part_of_a_full_copy_is_valid() -> None:
    tasks = tuple(a_task() for _ in range(500))

    assert parse_event(encode(snapshot_event(OWNER, 1, tasks))).event.change == SnapshotPart(1, 1, tasks)


def test_unknown_fields_are_ignored() -> None:
    event = with_task(priority="high") | {"tenant": "acme"}

    assert isinstance(parse_event(encode(event)).event.change, TaskSaved)


@pytest.mark.parametrize(
    ("event", "problem"),
    [
        (an_event() | {"schema": 2}, "schema: literal_error"),
        (an_event() | {"sequence": 0}, "sequence: greater_than_equal"),
        (an_event() | {"sequence": 2**53}, "sequence: less_than_equal"),
        (an_event() | {"sequence": "1"}, "sequence: int_type"),
        (an_event() | {"ownerId": "me"}, "ownerId: uuid_parsing"),
        (an_event() | {"type": TITLE}, "type: string_pattern_mismatch"),
        (an_event() | {"type": "task." + "x" * 96}, "type: string_too_long"),
        (an_event() | {"data": None}, "data: dict_type"),
        (an_event() | {"data": {}}, "data.task: missing"),
        (with_task(title=""), "data.task.title: string_too_short"),
        (with_task(title="x" * 201), "data.task.title: string_too_long"),
        (with_task(status="archived"), "data.task.status: enum"),
        (with_task(createdAt="2026-12-28T14:00:07"), "data.task.createdAt: timezone_aware"),
        (with_task(status="completed"), "completedAt: does not match the status"),
        (with_part(part=0), "data.part: greater_than_equal"),
        (with_part(parts=0), "data.parts: greater_than_equal"),
        (with_part(tasks=[a_raw_task()] * 501), "data.tasks: too_long"),
        (with_part(tasks=[a_raw_task(status="completed")]), "completedAt: does not match the status"),
        (with_request(reportId="../../etc/passwd"), "data.reportId: uuid_parsing"),
        (with_request(timeZone=""), "data.timeZone: string_too_short"),
        (with_request(timeZone="x" * 65), "data.timeZone: string_too_long"),
        (with_request(expiresAt="2026-12-28T14:00:07"), "data.expiresAt: timezone_aware"),
    ],
)
def test_a_message_outside_the_contract_says_which_field_is_wrong(event: Json, problem: str) -> None:
    with pytest.raises(MalformedEventError) as failure:
        parse_event(encode(event))

    assert failure.value.problems == [problem]


@pytest.mark.parametrize("body", [b"", b"[]", b"\xff\xfe", b'{"title": "cortado'])
def test_a_body_that_is_not_an_event_is_malformed(body: bytes) -> None:
    with pytest.raises(MalformedEventError):
        parse_event(body)


@pytest.mark.parametrize(
    "event",
    [
        with_task(status=TITLE),
        an_event() | {"sequence": TITLE},
        with_task(title=[TITLE]),
        with_part(tasks=[a_raw_task(status=TITLE)]),
    ],
)
def test_a_malformed_event_never_shows_what_it_brought(event: Json) -> None:
    with pytest.raises(MalformedEventError) as failure:
        parse_event(encode(event))

    # Sin `from None`, el error de Pydantic, que cita el dato rechazado, seguiría colgado de este.
    assert (TITLE in str(failure.value), failure.value.__suppress_context__) == (False, True)
