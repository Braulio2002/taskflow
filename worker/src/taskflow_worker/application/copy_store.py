from collections.abc import Sequence
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from typing import Protocol
from uuid import UUID

from taskflow_worker.application.unavailable import UnavailableError
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy


class CopyStoreUnavailableError(UnavailableError):
    """La base no responde ahora."""


class CopyTransaction(Protocol):
    async def lock_owner(self, owner_id: UUID) -> OwnerCopy:
        """Devuelve la fila bloqueada hasta el final de la transacción. Si es la primera vez de la persona, la crea."""
        ...

    async def save_owner(self, owner: OwnerCopy) -> None: ...

    async def tasks_of(self, owner_id: UUID) -> list[TaskCopy]:
        """Sin un orden definido."""
        ...

    async def save_tasks(self, owner_id: UUID, tasks: Sequence[TaskCopy]) -> None: ...

    async def delete_task(self, owner_id: UUID, task_id: UUID) -> None: ...

    async def delete_all_tasks(self, owner_id: UUID) -> None: ...

    async def save_report(self, report_id: UUID, owner_id: UUID, created_at: datetime) -> None:
        """Anota de quién son los archivos de un reporte. Si ya estaba anotado, no cambia nada."""
        ...

    async def delete_reports_of(self, owner_id: UUID) -> list[UUID]:
        """Devuelve los que borró."""
        ...

    async def delete_reports_before(self, moment: datetime) -> None: ...


class CopyStore(Protocol):
    def transaction(self) -> AbstractAsyncContextManager[CopyTransaction]:
        """Guarda todo al salir bien, y nada si algo falla. Si la base no responde, `CopyStoreUnavailableError`."""
        ...
