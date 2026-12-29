import type { UserId } from '../../../../shared/domain/user-id.ts';
import { RecordReportAnswer, type ReportAnswer } from '../../application/record-report-answer.use-case.ts';
import { RequestReport } from '../../application/request-report.use-case.ts';
import { SendSnapshot } from '../../application/send-snapshot.use-case.ts';
import type { Report, ReportId, ReportResult } from '../../domain/report.ts';
import type { TimeZone } from '../../domain/time-zone.ts';
import { InMemoryReports } from './in-memory-reports.ts';

export const REPORTS_PER_HOUR = 3;
export const SECOND = 1000;
const ownerId = 'owner' as UserId;

export const RESULT: ReportResult = {
  counts: { pending: 9, inProgress: 4, completed: 11 },
  averageResolutionSeconds: 133_200,
  slowest: [{ taskId: 'task-1', title: 'Separar los permisos', resolutionSeconds: 356_400 }],
};

/** Los casos de uso de reportes sobre almacenes en memoria, con un reloj que se mueve a mano. */
export class ReportsHarness {
  readonly store = new InMemoryReports();
  now = new Date('2026-12-29T14:00:00.000Z');
  readonly #requestReport: RequestReport;
  readonly #recordAnswer: RecordReportAnswer;
  readonly #sendSnapshot: SendSnapshot;

  constructor() {
    const clock = { now: () => this.now };
    let created = 0;
    const ids = {
      next: () => {
        created += 1;
        return `report-${String(created)}`;
      },
    };
    const { store: unitOfWork } = this;
    this.#requestReport = new RequestReport({ unitOfWork, clock, ids, reportsPerHour: REPORTS_PER_HOUR });
    this.#recordAnswer = new RecordReportAnswer({ unitOfWork, clock });
    this.#sendSnapshot = new SendSnapshot({ unitOfWork, clock });
  }

  advance(milliseconds: number): void {
    this.now = new Date(this.now.getTime() + milliseconds);
  }

  request(correlationId = 'tracking-code'): Promise<Report> {
    return this.#requestReport.execute({ ownerId, timeZone: 'America/Lima' as TimeZone, correlationId });
  }

  answer({ id, sequence }: Report, outcome?: ReportAnswer['outcome']): Promise<boolean> {
    const generated = { type: 'generated', result: RESULT, calculatedAt: this.now } as const;
    return this.#recordAnswer.execute({
      ownerId,
      reportId: id,
      requestSequence: sequence,
      outcome: outcome ?? generated,
    });
  }

  sendSnapshot({ id, sequence }: Pick<Report, 'id' | 'sequence'>): Promise<boolean> {
    return this.#sendSnapshot.execute({ ownerId, reportId: id, requestSequence: sequence });
  }

  stored(id: ReportId): Report {
    const report = this.store.reports.get(id);
    if (report === undefined) throw new Error(`There is no report ${id}`);
    return report;
  }
}
