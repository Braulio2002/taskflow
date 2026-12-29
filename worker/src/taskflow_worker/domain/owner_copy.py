from dataclasses import dataclass, replace
from enum import Enum, auto
from uuid import UUID

from taskflow_worker.domain.event import Event, UnknownChange


class Outcome(Enum):
    APPLIED = auto()
    ALREADY_APPLIED = auto()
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
            return Outcome.ALREADY_APPLIED, self
        if isinstance(event.change, UnknownChange):
            return Outcome.UNKNOWN_CHANGE, self._incomplete_at(event.sequence)
        if event.sequence > self.last_sequence + 1:
            return Outcome.GAP, self._incomplete_at(event.sequence)
        return Outcome.APPLIED, replace(self, last_sequence=event.sequence)

    def _incomplete_at(self, sequence: int) -> OwnerCopy:
        """Lo que falta solo se recupera con una copia completa, y la que estuviera llegando ya no sirve."""
        return replace(self, last_sequence=sequence, is_complete=False, snapshot_first_sequence=None)
