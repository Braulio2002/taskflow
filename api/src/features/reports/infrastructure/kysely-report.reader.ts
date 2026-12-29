import type { Database } from '../../../core/database/database.ts';
import { countChangedTasks } from '../../../core/outbox/changed-tasks.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { ReportReader } from '../application/reports.ports.ts';
import type { Report, ReportId } from '../domain/report.ts';
import { KyselyReportRepository } from './kysely-report.repository.ts';
import { REPORT_COLUMNS, toReport } from './report.row.ts';
import type { ReportsTables } from './reports.tables.ts';

export class KyselyReportReader implements ReportReader {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  find(ownerId: UserId, id: ReportId): Promise<Report | undefined> {
    return new KyselyReportRepository(this.#database.$extendTables<ReportsTables>(), ownerId).find(id);
  }

  async latest(ownerId: UserId, limit: number): Promise<readonly Report[]> {
    const rows = await this.#database
      .$extendTables<ReportsTables>()
      .selectFrom('reports')
      .select(REPORT_COLUMNS)
      .where('user_id', '=', ownerId)
      .orderBy('requested_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map(toReport);
  }

  countChangedTasks(ownerId: UserId, afterSequence: number): Promise<number> {
    return countChangedTasks(this.#database, ownerId, afterSequence);
  }
}
