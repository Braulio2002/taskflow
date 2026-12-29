import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { atTime, failReport, isWaitingFor, repeatRequest, type ReportId } from '../domain/report.ts';
import { reportRequested, snapshotSent } from './report-events.ts';
import type { ReportsStores, ReportsUnitOfWork } from './reports.ports.ts';

/** Con títulos del largo máximo, una parte pesa cerca de medio megabyte. */
const TASKS_PER_PART = 500;

export interface SendSnapshotCommand {
  readonly ownerId: UserId;
  readonly reportId: ReportId;
  readonly requestSequence: number;
}

interface Dependencies {
  readonly unitOfWork: ReportsUnitOfWork;
  readonly clock: Clock;
}

/**
 * ADR 0003: al worker le falta algún cambio. Se le envían todas las tareas y se repite el pedido, una sola vez por
 * reporte. Si después de eso le vuelve a faltar algo, el reporte falla: nunca sale uno incompleto.
 */
export class SendSnapshot {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  /** Dice si el pedido de la copia sirvió de algo. */
  async execute({ ownerId, reportId, requestSequence }: SendSnapshotCommand): Promise<boolean> {
    const { unitOfWork, clock } = this.#deps;
    return unitOfWork.run(ownerId, async (stores) => {
      const { reports, events } = stores;
      const now = clock.now();
      const stored = await reports.find(reportId);
      // Si al reporte se le acabó el tiempo, ya nadie lo espera: la copia se corrige con el siguiente.
      const report = stored && atTime(stored, now);
      if (report === undefined || !isWaitingFor(report, requestSequence)) return false;
      if (report.snapshotSentAt !== null) {
        await reports.update(failReport(report, 'COPY_INCOMPLETE', now));
        return true;
      }
      await this.#sendParts(stores, now);
      const sequence = await events.record(reportRequested(report, now));
      await reports.update(repeatRequest(report, sequence, now));
      return true;
    });
  }

  /** Siempre va al menos una parte: es la que vacía la copia, aunque la persona no tenga tareas. */
  async #sendParts({ snapshot, events }: ReportsStores, now: Date): Promise<void> {
    const parts = Math.max(1, Math.ceil((await snapshot.count()) / TASKS_PER_PART));
    let part = 0;
    for await (const tasks of snapshot.parts(TASKS_PER_PART)) {
      part += 1;
      await events.record(snapshotSent({ part, parts, tasks }, now));
    }
    if (part === 0) await events.record(snapshotSent({ part: 1, parts, tasks: [] }, now));
  }
}
