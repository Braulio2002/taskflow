import type { UserId } from '../../shared/domain/user-id.ts';
import type { Database } from '../database/database.ts';
import { toSafeInteger } from '../database/safe-integer.ts';
import type { OutboxTables } from './outbox.tables.ts';

/** BR-06: cuántas tareas distintas cambiaron después de un evento. El evento sigue ahí aunque ya se haya enviado. */
export async function countChangedTasks(database: Database, ownerId: UserId, afterSequence: number): Promise<number> {
  const { tasks } = await database
    .$extendTables<OutboxTables>()
    .selectFrom('outbox_events')
    .select((eb) => eb.fn.count<string>('task_id').distinct().as('tasks'))
    .where('user_id', '=', ownerId)
    .where('sequence', '>', String(afterSequence))
    .executeTakeFirstOrThrow();
  return toSafeInteger(tasks);
}
