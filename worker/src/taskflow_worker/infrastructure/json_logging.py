import json
import logging
import sys
import traceback
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import override

from taskflow_worker.infrastructure.failure_reason import failure_reason
from taskflow_worker.infrastructure.settings import LogLevel

_OWN_LOGGERS = "taskflow_worker"
_LEVELS: dict[LogLevel, int] = {
    "debug": logging.DEBUG,
    "info": logging.INFO,
    "warn": logging.WARNING,
    "error": logging.ERROR,
}
_LEVEL_NAMES: dict[int, LogLevel] = {number: name for name, number in _LEVELS.items()}
_STANDARD_FIELDS = frozenset(vars(logging.makeLogRecord({})))

correlation_id: ContextVar[str | None] = ContextVar("correlation_id", default=None)


def configure_logging(level: LogLevel) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.WARNING, handlers=[handler], force=True)
    logging.getLogger(_OWN_LOGGERS).setLevel(_LEVELS[level])


class JsonFormatter(logging.Formatter):
    """Una línea JSON por registro, con los mismos nombres que usa la API."""

    @override
    def format(self, record: logging.LogRecord) -> str:
        time = datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds")
        entry: dict[str, object] = {
            "level": _LEVEL_NAMES.get(record.levelno, "error"),
            "time": time.replace("+00:00", "Z"),
            "service": "worker",
        }
        if current := correlation_id.get():
            entry["correlationId"] = current
        entry |= _own_content(record) if record.name.startswith(_OWN_LOGGERS) else _library_content(record)
        if record.exc_info and (error := record.exc_info[1]):
            entry |= {"reason": failure_reason(error), "stack": _stack(error)}
        return json.dumps(entry, default=str)


def _own_content(record: logging.LogRecord) -> dict[str, object]:
    extra = {name: value for name, value in vars(record).items() if name not in _STANDARD_FIELDS}
    return {**extra, "message": record.getMessage()}


def _library_content(record: logging.LogRecord) -> dict[str, object]:
    """Solo la plantilla y su primera línea: en sus valores, una librería puede escribir el cuerpo de un mensaje."""
    return {"logger": record.name, "message": str(record.msg).partition("\n")[0]}


def _stack(error: BaseException) -> list[str]:
    """Dónde falló, sin el texto del error, que puede llevar un título."""
    return [f"{frame.filename}:{frame.lineno} {frame.name}" for frame in traceback.extract_tb(error.__traceback__)]
