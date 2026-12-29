from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID
from zoneinfo import ZoneInfo

from taskflow_worker.application.answers import Answer, Answers, ReportFailed, ReportGenerated, SnapshotRequested
from taskflow_worker.application.clock import Clock
from taskflow_worker.application.copy_store import CopyTransaction
from taskflow_worker.application.report_files import ReportFiles
from taskflow_worker.domain.event import Event, ReportRequested
from taskflow_worker.domain.owner_copy import OwnerCopy
from taskflow_worker.domain.report import Report

type FindTimeZone = Callable[[str], ZoneInfo]


@dataclass(frozen=True, slots=True)
class RequestExpired:
    report_id: UUID


type ReportResult = Answer | RequestExpired


class GenerateReport:
    """
    Contesta un pedido de reporte. El orden es fijo: archivos, respuesta y recién entonces el número, que guarda quien
    llama. Si algo se corta en el medio, el pedido vuelve y, si no venció, se repite todo sin daño (ADR 0005).
    """

    def __init__(self, files: ReportFiles, answers: Answers, clock: Clock, find_time_zone: FindTimeZone) -> None:
        self._files = files
        self._answers = answers
        self._clock = clock
        self._find_time_zone = find_time_zone
        self._last_generated: tuple[UUID, ReportGenerated] | None = None

    async def __call__(
        self, copy: CopyTransaction, owner: OwnerCopy, event: Event, request: ReportRequested
    ) -> ReportResult:
        if self._clock() >= request.expires_at:
            return RequestExpired(request.report_id)
        answer: Answer = SnapshotRequested(request.report_id)
        if owner.is_complete:
            answer = await self._generate(copy, event, request)
        await self._answers.send(event, answer)
        return answer

    async def _generate(
        self, copy: CopyTransaction, event: Event, request: ReportRequested
    ) -> ReportGenerated | ReportFailed:
        if self._last_generated is not None and self._last_generated[0] == event.id:
            # Faltó la confirmación de RabbitMQ: los archivos de este mismo pedido ya están escritos.
            return self._last_generated[1]
        tasks = await copy.tasks_of(event.owner_id)
        try:
            report = Report.of(
                tasks,
                report_id=request.report_id,
                time_zone=self._find_time_zone(request.time_zone),
                calculated_at=self._clock(),
            )
            await self._files.write(report)
        except Exception as error:  # noqa: BLE001 falle lo que falle, la persona tiene que saberlo ya; se registra con la respuesta
            return ReportFailed(request.report_id, error)
        await self._take_files_back_if_the_lock_was_lost(copy, event.owner_id, report.id)
        generated = ReportGenerated(report.id, report.calculated_at, report.figures)
        self._last_generated = (event.id, generated)
        return generated

    async def _take_files_back_if_the_lock_was_lost(
        self, copy: CopyTransaction, owner_id: UUID, report_id: UUID
    ) -> None:
        """
        Un worker congelado más de 30 segundos pierde la fila de la persona, y el otro puede borrar la cuenta antes de
        que estos archivos existan. Si la fila sigue siendo suya, quien la borre después ya los encuentra. No son los de
        otro worker: la fila se suelta a los 30 segundos (roles.sql), y para entonces el pedido ya venció.
        """
        try:
            await copy.lock_owner(owner_id)
        except Exception:
            # Cualquier error: dentro de la transacción, el de la base todavía no es `UnavailableError`.
            await self._files.delete([report_id])
            raise
