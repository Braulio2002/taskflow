import signal
from collections.abc import Iterator

import pytest


@pytest.fixture
def signals_as_they_were() -> Iterator[None]:
    """El worker cambia qué hace todo el proceso con estas señales, y aquí el proceso es el de las pruebas."""
    previous = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT)}
    yield
    for number, handler in previous.items():
        signal.signal(number, handler)
