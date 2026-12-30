from dataclasses import dataclass, replace
from enum import Enum, auto
from uuid import UUID

from taskflow_worker.domain.event import Event, ReportRequested, SnapshotPart, UnknownChange


class Outcome(Enum):
    APPLIED = auto()
    ALREADY_APPLIED = auto()
    LATE_REQUEST = auto()
    GAP = auto()
    UNKNOWN_CHANGE = auto()


@dataclass(frozen=True, slots=True)
class OwnerCopy:
    """Hasta qué número llegó la copia de una persona y si se puede confiar en ella (ADR 0003)."""

    owner_id: UUID
    last_sequence: int
    is_complete: bool
    snapshot_first_sequence: int | None

    def receive(self, event: Event) -> tuple[Outcome, OwnerCopy]:
        if event.sequence <= self.last_sequence:
            # Si RabbitMQ rechaza un pedido de reporte, los eventos que salieron después llegan antes que él y dejan un
            # hueco. Alguien espera ese reporte: hay que atenderlo, y con la copia incompleta se pide la completa.
            is_waited_for = isinstance(event.change, ReportRequested) and not self.is_complete
            return Outcome.LATE_REQUEST if is_waited_for else Outcome.ALREADY_APPLIED, self
        if isinstance(event.change, UnknownChange):
            return Outcome.UNKNOWN_CHANGE, self._incomplete_at(event.sequence)
        if isinstance(event.change, SnapshotPart) and event.change.part == 1:
            # Trae todo desde cero: no importa si antes faltaba algo.
            return Outcome.APPLIED, self._first_part_at(event.sequence, event.change.parts)
        if event.sequence > self.last_sequence + 1:
            return Outcome.GAP, self._incomplete_at(event.sequence)
        if isinstance(event.change, SnapshotPart):
            return self._next_part_at(event.sequence, event.change)
        return Outcome.APPLIED, replace(self, last_sequence=event.sequence)

    def _first_part_at(self, sequence: int, parts: int) -> OwnerCopy:
        is_whole = parts == 1
        first_sequence = None if is_whole else sequence
        return OwnerCopy(self.owner_id, sequence, is_complete=is_whole, snapshot_first_sequence=first_sequence)

    def _next_part_at(self, sequence: int, snapshot: SnapshotPart) -> tuple[Outcome, OwnerCopy]:
        if self.snapshot_first_sequence != sequence - snapshot.part + 1:
            return Outcome.GAP, self._incomplete_at(sequence)
        if snapshot.part == snapshot.parts:
            return Outcome.APPLIED, OwnerCopy(self.owner_id, sequence, is_complete=True, snapshot_first_sequence=None)
        return Outcome.APPLIED, replace(self, last_sequence=sequence)

    def _incomplete_at(self, sequence: int) -> OwnerCopy:
        """Lo que falta solo se recupera con una copia completa, y la que estuviera llegando ya no sirve."""
        return replace(self, last_sequence=sequence, is_complete=False, snapshot_first_sequence=None)
