from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy


class InMemoryCopyStore:
    """
    Cumple el mismo puerto que PostgreSQL, para probar el caso de uso sin base. No deshace nada si algo falla: eso y los
    bloqueos se prueban contra la base de verdad.
    """

    def __init__(self) -> None:
        self.owners: dict[UUID, OwnerCopy] = {}
        self.tasks: dict[UUID, dict[UUID, TaskCopy]] = {}

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[InMemoryCopyStore]:
        yield self

    async def lock_owner(self, owner_id: UUID) -> OwnerCopy:
        return self.owners.setdefault(owner_id, OwnerCopy(owner_id, 0, is_complete=True, snapshot_first_sequence=None))

    async def save_owner(self, owner: OwnerCopy) -> None:
        self.owners[owner.owner_id] = owner

    async def save_task(self, owner_id: UUID, task: TaskCopy) -> None:
        self.tasks.setdefault(owner_id, {})[task.task_id] = task

    async def delete_task(self, owner_id: UUID, task_id: UUID) -> None:
        self.tasks.get(owner_id, {}).pop(task_id, None)

    async def delete_all_tasks(self, owner_id: UUID) -> None:
        self.tasks.pop(owner_id, None)
