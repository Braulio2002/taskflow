import logging
from contextlib import AsyncExitStack

from aio_pika.abc import AbstractChannel, AbstractExchange
from aio_pika.exceptions import PublishError

from taskflow_worker.application.answers import Answer, AnswersUnavailableError, ReportFailed
from taskflow_worker.application.clock import Clock
from taskflow_worker.domain.event import Event
from taskflow_worker.infrastructure.answer_message import to_message
from taskflow_worker.infrastructure.rabbitmq import RabbitMqUnavailableError, open_channel, rabbitmq_failures
from taskflow_worker.infrastructure.settings import RabbitMqSettings

_ANSWERS_EXCHANGE = "taskflow.results"
_CONFIRM_SECONDS = 5

logger = logging.getLogger(__name__)


class RabbitMqAnswers:
    """
    Envía las respuestas a la API y espera a que RabbitMQ confirme que las guardó. Por su propia conexión: si RabbitMQ
    frena a quien publica, no deja de recibir los latidos ni las confirmaciones de la que consume. Se abre al primer uso
    y cada vez que falla.
    """

    def __init__(self, settings: RabbitMqSettings, clock: Clock) -> None:
        self._settings = settings
        self._clock = clock
        self._connection = AsyncExitStack[bool | None]()
        self._channel: AbstractChannel | None = None

    async def send(self, request: Event, answer: Answer) -> None:
        message = to_message(request, answer, self._clock())
        fields = {"type": message.type, "reportId": answer.report_id, "ownerId": request.owner_id}
        if isinstance(answer, ReportFailed):
            # La API solo recibe un código: la causa queda aquí, también si la respuesta no llega a salir.
            logger.error("could not generate the report", exc_info=answer.cause, extra=fields)
        try:
            with rabbitmq_failures():
                exchange = await self._exchange()
                await exchange.publish(message, routing_key=str(message.type), timeout=_CONFIRM_SECONDS)
        except RabbitMqUnavailableError as error:
            if isinstance(error.__cause__, PublishError):
                logger.error("no queue receives the answers: check the bindings of RabbitMQ", extra=fields)
            await self.close()
            raise AnswersUnavailableError from error
        logger.info("answer sent", extra=fields)

    async def close(self) -> None:
        self._channel = None
        await self._connection.aclose()

    async def _exchange(self) -> AbstractExchange:
        if self._channel is None or self._channel.is_closed:
            await self.close()
            self._channel = await self._connection.enter_async_context(
                open_channel(self._settings, "taskflow-worker answers")
            )
        # Sin declararlo: el usuario del worker solo puede escribir en él.
        return await self._channel.get_exchange(_ANSWERS_EXCHANGE, ensure=False)
