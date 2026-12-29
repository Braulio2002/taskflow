import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { ReportId } from '../domain/report.ts';
import { ReportNotFoundError } from '../domain/reports.errors.ts';
import type { ReportReader } from './reports.ports.ts';
import { viewReport, type ReportView } from './view-reports.ts';

interface Dependencies {
  readonly reader: ReportReader;
  readonly clock: Clock;
}

export class GetReport {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(ownerId: UserId, id: ReportId): Promise<ReportView> {
    const report = await this.#deps.reader.find(ownerId, id);
    if (report === undefined) throw new ReportNotFoundError();
    return viewReport(this.#deps, ownerId, report);
  }
}
