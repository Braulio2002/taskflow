import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import aio_pika
from aio_pika.abc import AbstractChannel, AbstractConnection

from support.events import Json, encode
from taskflow_worker.infrastructure.settings import RabbitMqSettings


class Queues:
    """RabbitMQ visto desde fuera del worker: publica como la API y mira cuánto hay en cada cola."""

    def __init__(self, publishing: AbstractChannel, watching: AbstractChannel) -> None:
        self._publishing = publishing
        self._watching = watching

    async def publish(self, *events: Json) -> None:
        """Con confirmación, como la API: al terminar, los eventos ya están en la cola."""
        exchange = await self._publishing.get_exchange("taskflow.events", ensure=False)
        for event in events:
            message = aio_pika.Message(
                encode(event),
                message_id=str(event["id"]),
                type=str(event["type"]),
                correlation_id=str(event["correlationId"]),
                delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
            )
            await exchange.publish(message, routing_key=str(event["type"]))

    async def count(self, name: str) -> int:
        """Cuántos esperan en la cola. No cuenta el que un worker tiene en la mano."""
        queue = await self._watching.declare_queue(name, passive=True)
        return queue.declaration_result.message_count or 0

    async def spent_attempts(self) -> object:
        """
        Toma el evento que sigue en la cola y dice cuántos intentos ya gastó. Como un consumidor más, porque esta cola
        solo entrega al que está activo.
        """
        queue = await self._watching.get_queue("worker.events", ensure=False)
        async with queue.iterator() as waiting:
            message = await anext(waiting)
            await message.ack()
        return message.headers.get("x-delivery-count", 0)

    async def put_dead_letter(self, body: bytes, message_id: str) -> None:
        message = aio_pika.Message(body, message_id=message_id)
        await self._watching.default_exchange.publish(message, routing_key="worker.events.dead")

    async def take_dead_letter(self) -> tuple[str | None, object, object]:
        """Qué evento era, por qué murió y en qué intento."""
        queue = await self._watching.get_queue("worker.events.dead", ensure=False)
        message = await queue.get()
        await message.ack()
        match message.headers["x-death"]:
            case [dict() as death]:
                return message.message_id, death["reason"], message.headers.get("x-delivery-count")
            case other:
                raise AssertionError(other)

    async def take_answer(self) -> list[Json]:
        """Saca la siguiente respuesta para la API, o nada si todavía no hay."""
        queue = await self._watching.get_queue("api.results", ensure=False)
        message = await queue.get(fail=False)
        if message is None:
            return []
        await message.ack()
        return [json.loads(message.body)]

    @asynccontextmanager
    async def without_anyone_for_the_answers(self) -> AsyncIterator[None]:
        """RabbitMQ acepta la respuesta, pero ninguna cola la recibe: se perdería sin que nadie lo note."""
        queue = await self._watching.get_queue("api.results", ensure=False)
        await queue.unbind("taskflow.results", routing_key="#")
        try:
            yield
        finally:
            await queue.bind("taskflow.results", routing_key="#")

    async def recreate_events_queue(self) -> None:
        """La borra, como podría hacer una persona por error, y la vuelve a crear igual."""
        await self._watching.queue_delete("worker.events")
        queue = await self._watching.declare_queue(
            "worker.events", durable=True, arguments={"x-queue-type": "quorum", "x-single-active-consumer": True}
        )
        await queue.bind("taskflow.events", routing_key="#")

    async def empty(self) -> None:
        for name in ("worker.events", "worker.events.dead", "api.results", "api.results.dead"):
            await (await self._watching.get_queue(name, ensure=False)).purge()


@asynccontextmanager
async def open_queues(publisher: RabbitMqSettings, watcher: RabbitMqSettings) -> AsyncIterator[Queues]:
    async with (
        await _connect(publisher) as publishing,
        await _connect(watcher) as watching,
    ):
        yield Queues(await publishing.channel(), await watching.channel())


async def _connect(settings: RabbitMqSettings) -> AbstractConnection:
    key = settings.password.get_secret_value()
    return await aio_pika.connect(
        host=settings.host, port=settings.port, virtualhost=settings.vhost, login=settings.user, password=key
    )
