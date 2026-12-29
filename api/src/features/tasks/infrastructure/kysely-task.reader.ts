import { sql } from 'kysely';
import { toSafeInteger } from '../../../core/database/safe-integer.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { TaskQuery, TaskReader } from '../application/tasks.ports.ts';
import type { SearchText } from '../domain/search-text.ts';
import { averageResolutionSeconds, type TaskSummary } from '../domain/task-summary.ts';
import type { Task, TaskId } from '../domain/task.ts';
import { TASK_COLUMNS, toTask } from './task.row.ts';
import type { TasksDatabase } from './tasks.tables.ts';

/** Con `strpos` y no con `LIKE`: así un «%» o un «_» que escriba la persona es solo un carácter más. */
const titleContains = (search: SearchText) => sql<boolean>`strpos(title_search, ${search}) > 0`;

export class KyselyTaskReader implements TaskReader {
  readonly #database: TasksDatabase;

  constructor(database: TasksDatabase) {
    this.#database = database;
  }

  async find(ownerId: UserId, id: TaskId): Promise<Task | undefined> {
    const row = await this.#database
      .selectFrom('tasks')
      .select(TASK_COLUMNS)
      .where('user_id', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row && toTask(row);
  }

  async list(ownerId: UserId, { status, search, after, limit }: TaskQuery): Promise<Task[]> {
    let query = this.#database
      .selectFrom('tasks')
      .select(TASK_COLUMNS)
      .where('user_id', '=', ownerId)
      .where('status', '=', status);
    if (search !== undefined) query = query.where(titleContains(search));
    if (after !== undefined) {
      // Comparar el par completo deja que el índice salte directo a la página, sin recorrer las anteriores.
      query = query.where((eb) =>
        eb(eb.refTuple('created_at', 'id'), '<', eb.tuple(eb.val(after.createdAt), eb.val<string>(after.id))),
      );
    }
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(limit).execute();
    return rows.map(toTask);
  }

  async summarize(ownerId: UserId, search: SearchText | undefined): Promise<TaskSummary> {
    let query = this.#database
      .selectFrom('tasks')
      .select((eb) => [
        'status',
        eb.fn.countAll<string>().as('tasks'),
        sql<string>`coalesce(sum(extract(epoch FROM completed_at - created_at) * 1000), 0)::bigint`.as('resolution_ms'),
      ])
      .where('user_id', '=', ownerId)
      .groupBy('status');
    if (search !== undefined) query = query.where(titleContains(search));

    const counts = { pending: 0, in_progress: 0, completed: 0 };
    let resolutionMs = 0;
    for (const row of await query.execute()) {
      counts[row.status] = toSafeInteger(row.tasks);
      resolutionMs += toSafeInteger(row.resolution_ms);
    }
    return { counts, averageResolutionSeconds: averageResolutionSeconds(resolutionMs, counts.completed) };
  }
}
