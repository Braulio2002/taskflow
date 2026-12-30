from collections.abc import Sequence
from dataclasses import dataclass
from typing import assert_never
from uuid import UUID

from taskflow_worker.application.clock import Clock
from taskflow_worker.application.copy_store import CopyStore, CopyTransaction
from taskflow_worker.application.generate_report import GenerateReport, ReportResult
from taskflow_worker.application.report_files import ReportFiles
from taskflow_worker.domain.event import (
    AccountDeleted,
    Event,
    ReportRequested,
    SnapshotPart,
    TaskDeleted,
    TaskSaved,
    UnknownChange,
)
from taskflow_worker.domain.owner_copy import Outcome, OwnerCopy


@dataclass(frozen=True, slots=True)
class Applied:
    outcome: Outcome
    report: ReportResult | None = None
    """Solo si el evento pedía un reporte."""


class ApplyEvent:
    """Lleva un cambio de la API a la copia del worker, una sola vez aunque llegue repetido."""

    def __init__(self, store: CopyStore, files: ReportFiles, generate_report: GenerateReport, clock: Clock) -> None:
        self._store = store
        self._files = files
        self._generate_report = generate_report
        self._clock = clock

    async def __call__(self, event: Event) -> Applied:
        if isinstance(event.change, ReportRequested):
            await self._register_files(event.owner_id, event.change.report_id)
        async with self._store.transaction() as copy:
            return await self._apply(copy, event)

    async def together(self, events: Sequence[Event]) -> list[Applied]:
        """
        Todos en una transacción, que espera al disco una sola vez: se guardan todos o ninguno. Es para cambios de
        tareas. Los demás eventos también escriben archivos o contestan, y eso no se deshace con la transacción.
        """
        async with self._store.transaction() as copy:
            return [await self._apply(copy, event) for event in events]

    async def _apply(self, copy: CopyTransaction, event: Event) -> Applied:
        # El número se mira con la fila ya bloqueada: otro worker puede haber aplicado este mismo evento.
        owner = await copy.lock_owner(event.owner_id)
        outcome, updated = owner.receive(event)
        if outcome is Outcome.ALREADY_APPLIED:
            return Applied(outcome)
        report = await self._apply_change(copy, updated, event)
        await copy.save_owner(updated)
        return Applied(outcome, report)

    async def _register_files(self, owner_id: UUID, report_id: UUID) -> None:
        """
        En su propia transacción: si la siguiente se deshace, los archivos ya están escritos, y sin saber de quién son
        se quedarían ahí al borrar la cuenta.
        """
        async with self._store.transaction() as copy:
            await copy.lock_owner(owner_id)
            await copy.save_report(report_id, owner_id, self._clock())

    async def _apply_change(self, copy: CopyTransaction, owner: OwnerCopy, event: Event) -> ReportResult | None:
        match event.change:
            case TaskSaved(task):
                await copy.save_tasks(owner.owner_id, [task])
            case TaskDeleted(task_id):
                await copy.delete_task(owner.owner_id, task_id)
            case AccountDeleted():
                # La persona conserva su fila, que ya solo dice hasta qué número llegó. Sin ella, un evento atrasado
                # parecería el primero de alguien nuevo y devolvería tareas que se borraron.
                await copy.delete_all_tasks(owner.owner_id)
                await self._files.delete(await copy.delete_reports_of(owner.owner_id))
            case SnapshotPart(part, _, tasks):
                if part == 1:
                    await copy.delete_all_tasks(owner.owner_id)
                await copy.save_tasks(owner.owner_id, tasks)
            case ReportRequested() as request:
                return await self._generate_report(copy, owner, event, request)
            case UnknownChange():
                pass
            case _:
                assert_never(event.change)
        return None
