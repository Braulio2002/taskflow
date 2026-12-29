from collections.abc import Callable

from taskflow_worker.application.answers import Answer
from taskflow_worker.domain.event import Event


class RecordedAnswers:
    """Anota lo que se le contestaría a la API. La prueba puede hacerlo fallar o mirar qué hay justo en ese momento."""

    def __init__(self) -> None:
        self.sent: list[tuple[Event, Answer]] = []
        self.failure: Exception | None = None
        self.before_sending: Callable[[], None] = lambda: None

    @property
    def answers(self) -> list[Answer]:
        return [answer for _, answer in self.sent]

    async def send(self, request: Event, answer: Answer) -> None:
        self.before_sending()
        if self.failure is not None:
            raise self.failure
        self.sent.append((request, answer))
