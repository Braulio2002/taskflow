import { createHash } from 'node:crypto';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { IdempotencyKeyRepository } from '../application/tasks.ports.ts';
import type { Task, TaskContent, TaskId } from '../domain/task.ts';
import type { TasksDatabase } from './tasks.tables.ts';

/** Una huella y no el texto: así la tabla no guarda una segunda copia de lo que escribió la persona. */
function hashOf({ title, description }: TaskContent): Buffer {
  return createHash('sha256')
    .update(JSON.stringify([title, description]))
    .digest();
}

export class KyselyIdempotencyKeyRepository implements IdempotencyKeyRepository {
  readonly #database: TasksDatabase;
  readonly #ownerId: UserId;

  constructor(database: TasksDatabase, ownerId: UserId) {
    this.#database = database;
    this.#ownerId = ownerId;
  }

  async find(key: string, content: TaskContent): Promise<{ taskId: TaskId; hasSameContent: boolean } | undefined> {
    const row = await this.#database
      .selectFrom('idempotency_keys')
      .select(['task_id', 'request_hash'])
      .where('user_id', '=', this.#ownerId)
      .where('idempotency_key', '=', key)
      .executeTakeFirst();
    if (row === undefined) return undefined;
    return { taskId: row.task_id as TaskId, hasSameContent: hashOf(content).equals(row.request_hash) };
  }

  async add(key: string, task: Task): Promise<void> {
    await this.#database
      .insertInto('idempotency_keys')
      .values({
        user_id: this.#ownerId,
        idempotency_key: key,
        request_hash: hashOf(task),
        task_id: task.id,
        created_at: task.createdAt,
      })
      .execute();
  }
}
