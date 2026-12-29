from typing import assert_never

from taskflow_worker.application.copy_store import CopyStore, CopyTransaction
from taskflow_worker.domain.event import AccountDeleted, Event, TaskDeleted, TaskSaved, UnknownChange
from taskflow_worker.domain.owner_copy import Outcome


class ApplyEvent:
    """Lleva un cambio de la API a la copia del worker, una sola vez aunque llegue repetido."""

    def __init__(self, store: CopyStore) -> None:
        self._store = store

    async def __call__(self, event: Event) -> Outcome:
        async with self._store.transaction() as copy:
            # El número se mira con la fila ya bloqueada: otro worker puede haber aplicado este mismo evento.
            owner = await copy.lock_owner(event.owner_id)
            outcome, updated = owner.receive(event)
            if outcome is not Outcome.ALREADY_APPLIED:
                await copy.save_owner(updated)
                await _apply_change(copy, event)
        return outcome


async def _apply_change(copy: CopyTransaction, event: Event) -> None:
    match event.change:
        case TaskSaved(task):
            await copy.save_task(event.owner_id, task)
        case TaskDeleted(task_id):
            await copy.delete_task(event.owner_id, task_id)
        case AccountDeleted():
            # La persona conserva su fila, que ya solo dice hasta qué número llegó. Sin ella, un evento atrasado
            # parecería el primero de alguien nuevo y devolvería tareas que se borraron.
            await copy.delete_all_tasks(event.owner_id)
        case UnknownChange():
            pass
        case _:
            assert_never(event.change)
