from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID

from taskflow_worker.application.unavailable import UnavailableError
from taskflow_worker.domain.event import Event
from taskflow_worker.domain.report import Figures


@dataclass(frozen=True, slots=True)
class ReportGenerated:
    """Los archivos ya se pueden leer."""

    report_id: UUID
    calculated_at: datetime
    figures: Figures


@dataclass(frozen=True, slots=True)
class ReportFailed:
    report_id: UUID
    cause: Exception
    """Solo para los registros: la API recibe un código."""


@dataclass(frozen=True, slots=True)
class SnapshotRequested:
    """A la copia le falta algo: la API la envía completa y repite el pedido."""

    report_id: UUID


type Answer = ReportGenerated | ReportFailed | SnapshotRequested


class AnswersUnavailableError(UnavailableError):
    """No se sabe si la respuesta llegó. Se puede enviar otra vez: la API reconoce una repetida."""


class Answers(Protocol):
    async def send(self, request: Event, answer: Answer) -> None:
        """Al terminar, la respuesta ya está guardada en la cola de la API. Si no, `AnswersUnavailableError`."""
        ...
