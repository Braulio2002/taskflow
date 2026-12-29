import type { Database } from '../../../core/database/database.ts';
import { toSafeInteger } from '../../../core/database/safe-integer.ts';
import type { JsonObject } from '../../../shared/application/event-recorder.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { toWorkerTask } from '../application/task-events.ts';
import { TASK_COLUMNS, toTask } from './task.row.ts';
import type { TasksDatabase, TasksTables } from './tasks.tables.ts';

/** Todas las tareas de una persona, con la misma forma en que el worker recibe cada cambio (ADR 0003). */
export class TaskSnapshot {
  readonly #database: TasksDatabase;
  readonly #ownerId: UserId;

  /** Dentro de una transacción que ya bloqueó a la persona: si no, una tarea podría cambiar entre dos partes. */
  constructor(transaction: Database, ownerId: UserId) {
    this.#database = transaction.$extendTables<TasksTables>();
    this.#ownerId = ownerId;
  }

  async count(): Promise<number> {
    const { tasks } = await this.#database
      .selectFrom('tasks')
      .select((eb) => eb.fn.countAll<string>().as('tasks'))
      .where('user_id', '=', this.#ownerId)
      .executeTakeFirstOrThrow();
    return toSafeInteger(tasks);
  }

  async *parts(size: number): AsyncGenerator<readonly JsonObject[]> {
    let rows = await this.#read(size);
    while (rows.length > 0) {
      yield rows.map((row) => toWorkerTask(toTask(row)));
      const last = rows.length < size ? undefined : rows.at(-1);
      rows = last ? await this.#read(size, last.id) : [];
    }
  }

  #read(size: number, afterId?: string) {
    let query = this.#database.selectFrom('tasks').select(TASK_COLUMNS).where('user_id', '=', this.#ownerId);
    if (afterId !== undefined) query = query.where('id', '>', afterId);
    return query.orderBy('id').limit(size).execute();
  }
}
