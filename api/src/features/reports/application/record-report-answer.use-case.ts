import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import {
  acceptsResultOf,
  atTime,
  completeReport,
  failReport,
  isWaitingFor,
  type ReportFailureCode,
  type ReportId,
  type ReportResult,
} from '../domain/report.ts';
import type { ReportsUnitOfWork } from './reports.ports.ts';

export interface ReportAnswer {
  readonly ownerId: UserId;
  readonly reportId: ReportId;
  /** A qué pedido contesta. */
  readonly requestSequence: number;
  readonly outcome:
    | { readonly type: 'generated'; readonly result: ReportResult; readonly calculatedAt: Date }
    | { readonly type: 'failed'; readonly code: ReportFailureCode };
}

interface Dependencies {
  readonly unitOfWork: ReportsUnitOfWork;
  readonly clock: Clock;
}

/** FR-14: guarda lo que contestó el worker. Recibir dos veces la misma respuesta no cambia nada. */
export class RecordReportAnswer {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  /** Dice si la respuesta sirvió de algo. */
  async execute({ ownerId, reportId, requestSequence, outcome }: ReportAnswer): Promise<boolean> {
    const { unitOfWork, clock } = this.#deps;
    return unitOfWork.run(ownerId, async ({ reports }) => {
      const report = await reports.find(reportId);
      if (report === undefined) return false;
      const now = clock.now();
      if (outcome.type === 'generated') {
        if (!acceptsResultOf(report, requestSequence)) return false;
        const { result, calculatedAt } = outcome;
        await reports.update(completeReport(report, result, { calculatedAt, readyAt: now }));
        return true;
      }
      // Si ya figuraba como fallido por tiempo, así se queda: es lo que la persona ya vio.
      const seen = atTime(report, now);
      if (!isWaitingFor(seen, requestSequence)) return false;
      await reports.update(failReport(seen, outcome.code, now));
      return true;
    });
  }
}
