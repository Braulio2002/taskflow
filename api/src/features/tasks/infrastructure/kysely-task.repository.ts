import type { UserId } from '../../../shared/domain/user-id.ts';
import type { TaskRepository } from '../application/tasks.ports.ts';
import { toSearchText } from '../domain/search-text.ts';
import type { Task, TaskId } from '../domain/task.ts';
import { countTasks } from './count-tasks.ts';
import { TASK_COLUMNS, toTask } from './task.row.ts';
import type { TasksDatabase } from './tasks.tables.ts';

/** Toda consulta lleva a la persona dueña: una tarea ajena es, para esta clase, una que no existe (FR-11). */
export class KyselyTaskRepository implements TaskRepository {
  readonly #database: TasksDatabase;
  readonly #ownerId: UserId;

  constructor(database: TasksDatabase, ownerId: UserId) {
    this.#database = database;
    this.#ownerId = ownerId;
  }

  async find(id: TaskId): Promise<Task | undefined> {
    const row = await this.#database
      .selectFrom('tasks')
      .select(TASK_COLUMNS)
      .where('user_id', '=', this.#ownerId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row && toTask(row);
  }

  count(): Promise<number> {
    return countTasks(this.#database, this.#ownerId);
  }

  async add(task: Task): Promise<void> {
    await this.#database
      .insertInto('tasks')
      .values({
        id: task.id,
        user_id: this.#ownerId,
        title: task.title,
        title_search: toSearchText(task.title),
        description: task.description,
        status: task.status,
        created_at: task.createdAt,
        started_at: task.startedAt,
        completed_at: task.completedAt,
        version: task.version,
        updated_at: task.createdAt,
      })
      .execute();
  }

  async update(task: Task, now: Date): Promise<void> {
    await this.#database
      .updateTable('tasks')
      .set({
        title: task.title,
        title_search: toSearchText(task.title),
        description: task.description,
        status: task.status,
        started_at: task.startedAt,
        completed_at: task.completedAt,
        version: task.version,
        updated_at: now,
      })
      .where('user_id', '=', this.#ownerId)
      .where('id', '=', task.id)
      .execute();
  }

  async delete(id: TaskId): Promise<boolean> {
    const { numDeletedRows } = await this.#database
      .deleteFrom('tasks')
      .where('user_id', '=', this.#ownerId)
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    return numDeletedRows > 0n;
  }
}
