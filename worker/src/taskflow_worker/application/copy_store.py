from contextlib import AbstractAsyncContextManager
from typing import Protocol
from uuid import UUID

from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.task_copy import TaskCopy


class CopyStoreUnavailableError(Exception):
    """La base no responde ahora. El mensaje no tiene la culpa: repetirlo más tarde sí puede funcionar."""


class CopyTransaction(Protocol):
    async def lock_owner(self, owner_id: UUID) -> OwnerCopy:
        """Devuelve la fila bloqueada hasta el final de la transacción. Si es la primera vez de la persona, la crea."""
        ...

    async def save_owner(self, owner: OwnerCopy) -> None: ...

    async def save_task(self, owner_id: UUID, task: TaskCopy) -> None: ...

    async def delete_task(self, owner_id: UUID, task_id: UUID) -> None: ...

    async def delete_all_tasks(self, owner_id: UUID) -> None: ...


class CopyStore(Protocol):
    def transaction(self) -> AbstractAsyncContextManager[CopyTransaction]:
        """Guarda todo al salir bien, y nada si algo falla. Si la base no responde, `CopyStoreUnavailableError`."""
        ...
