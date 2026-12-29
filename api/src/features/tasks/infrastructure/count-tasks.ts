import { toSafeInteger } from '../../../core/database/safe-integer.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { TasksDatabase } from './tasks.tables.ts';

export async function countTasks(database: TasksDatabase, ownerId: UserId): Promise<number> {
  const { tasks } = await database
    .selectFrom('tasks')
    .select((eb) => eb.fn.countAll<string>().as('tasks'))
    .where('user_id', '=', ownerId)
    .executeTakeFirstOrThrow();
  return toSafeInteger(tasks);
}
