import type { Clock } from '../../../shared/application/clock.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { atTime, expiryOf, requestReport, type Report, type ReportId } from '../domain/report.ts';
import { TooManyReportsError } from '../domain/reports.errors.ts';
import type { TimeZone } from '../domain/time-zone.ts';
import { reportRequested } from './report-events.ts';
import type { ReportRepository, ReportsUnitOfWork } from './reports.ports.ts';

const HOUR_MS = 3_600_000;

export interface RequestReportCommand {
  readonly ownerId: UserId;
  readonly timeZone: TimeZone;
  readonly correlationId: string;
}

interface Dependencies {
  readonly unitOfWork: ReportsUnitOfWork;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly reportsPerHour: number;
}

/** FR-13 y BR-07: pide un reporte, o devuelve el que ya está en marcha. */
export class RequestReport {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ ownerId, timeZone, correlationId }: RequestReportCommand): Promise<Report> {
    const { unitOfWork, clock, ids } = this.#deps;
    return unitOfWork.run(ownerId, async ({ reports, events }) => {
      const now = clock.now();
      const current = await reports.findInProgress();
      if (current !== undefined) {
        const updated = atTime(current, now);
        if (updated === current) return current;
        // Se le acabó el tiempo y nadie contestó: deja su lugar al nuevo.
        await reports.update(updated);
      }
      await this.#checkLimit(reports, now);

      const request = { id: ids.next() as ReportId, timeZone, expiresAt: expiryOf(now) };
      const sequence = await events.record(reportRequested(request, now));
      const report = requestReport({ ...request, correlationId, requestedAt: now, sequence });
      await reports.add(report);
      return report;
    });
  }

  async #checkLimit(reports: ReportRepository, now: Date): Promise<void> {
    const { reportsPerHour } = this.#deps;
    const recent = await reports.requestTimesSince(new Date(now.getTime() - HOUR_MS));
    // Hay lugar cuando el más antiguo de los que cuentan cumpla una hora.
    const oldest = recent.at(-reportsPerHour);
    if (oldest === undefined) return;
    throw new TooManyReportsError(Math.ceil((oldest.getTime() + HOUR_MS - now.getTime()) / 1000));
  }
}
