from dataclasses import dataclass, field
from datetime import datetime
from zoneinfo import ZoneInfo

from support.in_memory_copy_store import InMemoryCopyStore
from support.in_memory_report_files import InMemoryReportFiles
from support.recorded_answers import RecordedAnswers
from support.reports import CALCULATED_AT
from taskflow_worker.application.apply_event import ApplyEvent
from taskflow_worker.application.generate_report import GenerateReport


@dataclass(slots=True)
class InMemoryWorker:
    """El caso de uso con todo lo que lo rodea en memoria."""

    store: InMemoryCopyStore = field(default_factory=InMemoryCopyStore)
    files: InMemoryReportFiles = field(default_factory=InMemoryReportFiles)
    answers: RecordedAnswers = field(default_factory=RecordedAnswers)
    now: datetime = CALCULATED_AT
    apply_event: ApplyEvent = field(init=False)

    def __post_init__(self) -> None:
        generate_report = GenerateReport(self.files, self.answers, lambda: self.now, ZoneInfo)
        self.apply_event = ApplyEvent(self.store, self.files, generate_report, lambda: self.now)
