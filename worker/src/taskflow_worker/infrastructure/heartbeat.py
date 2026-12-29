import tempfile
import time
from pathlib import Path

_HEARTBEAT_FILE = Path(tempfile.gettempdir()) / "taskflow-worker-heartbeat"

# Sin nada que hacer, el worker late cada 3 segundos. Con 15 sin avanzar ya no es solo un mensaje lento.
_MAX_AGE_SECONDS = 15


class Heartbeat:
    """La señal de que el worker avanza: un archivo, porque no tiene ningún puerto abierto."""

    def __init__(self, file: Path = _HEARTBEAT_FILE) -> None:
        self._file = file

    def beat(self) -> None:
        self._file.touch()

    def is_recent(self) -> bool:
        try:
            return time.time() - self._file.stat().st_mtime < _MAX_AGE_SECONDS
        except FileNotFoundError:
            return False
