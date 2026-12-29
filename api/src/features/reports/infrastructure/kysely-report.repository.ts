import type { UserId } from '../../../shared/domain/user-id.ts';
import type { ReportRepository } from '../application/reports.ports.ts';
import type { Report, ReportId } from '../domain/report.ts';
import { REPORT_COLUMNS, toReport, toRow } from './report.row.ts';
import type { ReportsDatabase } from './reports.tables.ts';

/** Toda consulta lleva a la persona dueña: un reporte ajeno es, para esta clase, uno que no existe (FR-11). */
export class KyselyReportRepository implements ReportRepository {
  readonly #database: ReportsDatabase;
  readonly #ownerId: UserId;

  constructor(database: ReportsDatabase, ownerId: UserId) {
    this.#database = database;
    this.#ownerId = ownerId;
  }

  async find(id: ReportId): Promise<Report | undefined> {
    const row = await this.#database
      .selectFrom('reports')
      .select(REPORT_COLUMNS)
      .where('user_id', '=', this.#ownerId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row && toReport(row);
  }

  async findInProgress(): Promise<Report | undefined> {
    const row = await this.#database
      .selectFrom('reports')
      .select(REPORT_COLUMNS)
      .where('user_id', '=', this.#ownerId)
      .where('ready_at', 'is', null)
      .where('failed_at', 'is', null)
      .executeTakeFirst();
    return row && toReport(row);
  }

  async requestTimesSince(since: Date): Promise<readonly Date[]> {
    const rows = await this.#database
      .selectFrom('reports')
      .select('requested_at')
      .where('user_id', '=', this.#ownerId)
      .where('requested_at', '>', since)
      .orderBy('requested_at')
      .execute();
    return rows.map((row) => row.requested_at);
  }

  async add(report: Report): Promise<void> {
    await this.#database
      .insertInto('reports')
      .values({ ...toRow(report), user_id: this.#ownerId })
      .execute();
  }

  async update(report: Report): Promise<void> {
    await this.#database
      .updateTable('reports')
      .set(toRow(report))
      .where('user_id', '=', this.#ownerId)
      .where('id', '=', report.id)
      .execute();
  }
}
