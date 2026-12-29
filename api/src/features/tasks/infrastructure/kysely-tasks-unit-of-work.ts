import type { Database } from '../../../core/database/database.ts';
import { KyselyEventRecorder } from '../../../core/outbox/kysely-event-recorder.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { TasksStores, TasksUnitOfWork } from '../application/tasks.ports.ts';
import { KyselyIdempotencyKeyRepository } from './kysely-idempotency-key.repository.ts';
import { KyselyTaskRepository } from './kysely-task.repository.ts';
import type { TasksTables } from './tasks.tables.ts';

export class KyselyTasksUnitOfWork implements TasksUnitOfWork {
  readonly #database: Database;
  readonly #ids: IdGenerator;

  constructor(database: Database, ids: IdGenerator) {
    this.#database = database;
    this.#ids = ids;
  }

  run<Result>(ownerId: UserId, work: (stores: TasksStores) => Promise<Result>): Promise<Result> {
    return this.#database.transaction().execute(async (transaction) => {
      const events = await KyselyEventRecorder.lockOwner(transaction, ownerId, this.#ids);
      const tables = transaction.$extendTables<TasksTables>();
      return work({
        tasks: new KyselyTaskRepository(tables, ownerId),
        idempotencyKeys: new KyselyIdempotencyKeyRepository(tables, ownerId),
        events,
      });
    });
  }
}
