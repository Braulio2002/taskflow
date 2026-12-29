import type { Database } from '../../../core/database/database.ts';
import { KyselyEventRecorder } from '../../../core/outbox/kysely-event-recorder.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { TaskSnapshot } from '../../tasks/index.ts';
import type { ReportsStores, ReportsUnitOfWork } from '../application/reports.ports.ts';
import { KyselyReportRepository } from './kysely-report.repository.ts';
import type { ReportsTables } from './reports.tables.ts';

export class KyselyReportsUnitOfWork implements ReportsUnitOfWork {
  readonly #database: Database;
  readonly #ids: IdGenerator;

  constructor(database: Database, ids: IdGenerator) {
    this.#database = database;
    this.#ids = ids;
  }

  run<Result>(ownerId: UserId, work: (stores: ReportsStores) => Promise<Result>): Promise<Result> {
    return this.#database.transaction().execute(async (transaction) => {
      const events = await KyselyEventRecorder.lockOwner(transaction, ownerId, this.#ids);
      return work({
        reports: new KyselyReportRepository(transaction.$extendTables<ReportsTables>(), ownerId),
        snapshot: new TaskSnapshot(transaction, ownerId),
        events,
      });
    });
  }
}
