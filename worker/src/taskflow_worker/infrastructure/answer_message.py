import json
from datetime import datetime
from typing import assert_never
from uuid import uuid5

from aio_pika import DeliveryMode, Message

from taskflow_worker.application.answers import Answer, ReportFailed, ReportGenerated, SnapshotRequested
from taskflow_worker.domain.event import Event
from taskflow_worker.infrastructure.instant import to_instant


def to_message(request: Event, answer: Answer, occurred_at: datetime) -> Message:
    """Como la pide `contracts/events/worker-to-api.schema.json`."""
    answer_type, details = _details(answer)
    # Sale del pedido y no del azar: si hay que repetir la respuesta, se reconoce como la misma.
    answer_id = str(uuid5(request.id, answer_type))
    body = {
        "id": answer_id,
        "type": answer_type,
        "schema": 1,
        "occurredAt": to_instant(occurred_at),
        "ownerId": str(request.owner_id),
        "correlationId": str(request.correlation_id),
        "causationId": str(request.id),
        "data": {"reportId": str(answer.report_id), "requestSequence": request.sequence, **details},
    }
    return Message(
        json.dumps(body, ensure_ascii=False).encode(),
        message_id=answer_id,
        type=answer_type,
        correlation_id=str(request.correlation_id),
        content_type="application/json",
        delivery_mode=DeliveryMode.PERSISTENT,
    )


def _details(answer: Answer) -> tuple[str, dict[str, object]]:
    match answer:
        case ReportGenerated(_, calculated_at, figures):
            return "report.generated", {
                "calculatedAt": to_instant(calculated_at),
                "counts": {
                    "pending": figures.pending,
                    "inProgress": figures.in_progress,
                    "completed": figures.completed,
                },
                "averageResolutionSeconds": figures.average_resolution_seconds,
                "slowest": [
                    {"taskId": str(task.task_id), "title": task.title, "resolutionSeconds": task.resolution_seconds}
                    for task in figures.slowest
                ],
            }
        case ReportFailed():
            return "report.failed", {"code": "GENERATION_FAILED"}
        case SnapshotRequested():
            return "snapshot.requested", {}
        case _:
            assert_never(answer)
