import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { ReportReader } from './reports.ports.ts';
import { viewReport, type ReportView } from './view-reports.ts';

interface Dependencies {
  readonly reader: ReportReader;
  readonly clock: Clock;
}

/** Los últimos reportes, del más nuevo al más antiguo. */
export class ListReports {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(ownerId: UserId, limit: number): Promise<readonly ReportView[]> {
    const views: ReportView[] = [];
    // De uno en uno, para no ocupar todas las conexiones a la base con una sola petición.
    for (const report of await this.#deps.reader.latest(ownerId, limit)) {
      views.push(await viewReport(this.#deps, ownerId, report));
    }
    return views;
  }
}
