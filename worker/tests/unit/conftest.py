import logging
from collections.abc import Iterator

import pytest


@pytest.fixture
def logging_as_it_was() -> Iterator[None]:
    """`configure_logging` cambia los registros de todo el proceso, y aquí el proceso es el de las pruebas."""
    root, own = logging.getLogger(), logging.getLogger("taskflow_worker")
    handlers, root_level, own_level = root.handlers[:], root.level, own.level
    yield
    root.handlers[:] = handlers
    root.setLevel(root_level)
    own.setLevel(own_level)
