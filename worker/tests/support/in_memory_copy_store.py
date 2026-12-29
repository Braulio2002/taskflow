from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import datetime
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
        self.reports: dict[UUID, tuple[UUID, datetime]] = {}

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[InMemoryCopyStore]:
        yield self

    async def lock_owner(self, owner_id: UUID) -> OwnerCopy:
        return self.owners.setdefault(owner_id, OwnerCopy(owner_id, 0, is_complete=True, snapshot_first_sequence=None))

    async def save_owner(self, owner: OwnerCopy) -> None:
        self.owners[owner.owner_id] = owner

    async def tasks_of(self, owner_id: UUID) -> list[TaskCopy]:
        return list(self.tasks.get(owner_id, {}).values())

    async def save_tasks(self, owner_id: UUID, tasks: Sequence[TaskCopy]) -> None:
        self.tasks.setdefault(owner_id, {}).update({task.task_id: task for task in tasks})

    async def delete_task(self, owner_id: UUID, task_id: UUID) -> None:
        self.tasks.get(owner_id, {}).pop(task_id, None)

    async def delete_all_tasks(self, owner_id: UUID) -> None:
        self.tasks.pop(owner_id, None)

    async def save_report(self, report_id: UUID, owner_id: UUID, created_at: datetime) -> None:
        self.reports.setdefault(report_id, (owner_id, created_at))

    async def delete_reports_of(self, owner_id: UUID) -> list[UUID]:
        deleted = [report_id for report_id, (owner, _) in self.reports.items() if owner == owner_id]
        for report_id in deleted:
            del self.reports[report_id]
        return deleted

    async def delete_reports_before(self, moment: datetime) -> None:
        self.reports = {report_id: report for report_id, report in self.reports.items() if report[1] >= moment}
