from datetime import UTC, datetime
from uuid import uuid7

import pytest

from support.events import a_task, envelope, task_event
from support.system import System
from taskflow_worker.infrastructure import rabbitmq
from taskflow_worker.infrastructure.dead_letter_queue import read_dead_letters
from taskflow_worker.infrastructure.failure_reason import failure_reason

QUEUE = "worker.events.dead"


async def test_the_operator_sees_who_died_and_why_but_not_the_title(system: System) -> None:
    owner_id = uuid7()
    event = task_event(owner_id, 7, a_task("Preparar la demo")) | {"schema": 2}
    await system.queues.publish(event)
    async with system.worker():
        await system.has_dead_letters()

    async with rabbitmq.open_channel(system.services.rabbitmq_for("operator"), "tests operator") as channel:
        [letter] = await read_dead_letters(channel, QUEUE)

    died_at = letter.pop("diedAt")
    assert isinstance(died_at, datetime)
    assert abs((datetime.now(UTC) - died_at).total_seconds()) < 60
    assert letter == {
        "type": "task.created",
        "eventId": event["id"],
        "ownerId": owner_id,
        "sequence": 7,
        "correlationId": event["correlationId"],
        "reason": "rejected",
    }


async def test_looking_many_times_loses_nothing(system: System) -> None:
    more_than_the_default_limit, seen = 25, []
    await system.queues.publish(
        *(envelope("task.created", {}, owner_id=uuid7(), sequence=number) for number in range(1, 4))
    )
    async with system.worker():
        await system.has_dead_letters(3)

    for _ in range(more_than_the_default_limit):
        async with rabbitmq.open_channel(system.services.rabbitmq_for("operator"), "tests operator") as channel:
            seen = [letter["sequence"] for letter in await read_dead_letters(channel, QUEUE)]

    assert seen == [1, 2, 3]
    assert await system.queues.count(QUEUE) == 3


@pytest.mark.parametrize(
    ("body", "readable"), [(b"\xff not JSON", {}), (b'{"ownerId": "me", "sequence": 7}', {"sequence": 7})]
)
async def test_a_message_that_nobody_understands_is_listed_with_what_can_be_read(
    system: System, body: bytes, readable: dict[str, object]
) -> None:
    await system.queues.put_dead_letter(body, message_id="by hand")

    async with rabbitmq.open_channel(system.services.rabbitmq_for("operator"), "tests operator") as channel:
        [letter] = await read_dead_letters(channel, QUEUE)

    known = {name: value for name, value in letter.items() if value is not None}
    assert known == {"eventId": "by hand"} | readable


async def test_the_operator_cannot_look_at_the_events_queue(system: System) -> None:
    async with rabbitmq.open_channel(system.services.rabbitmq_for("operator"), "tests operator") as channel:
        with pytest.raises(rabbitmq.RabbitMqUnavailableError) as failure:
            await read_dead_letters(channel, "worker.events")

    assert failure_reason(failure.value).startswith("RabbitMqUnavailableError from ChannelAccessRefused")
