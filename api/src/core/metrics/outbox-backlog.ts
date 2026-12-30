import type { Database } from '../database/database.ts';
import { toSafeInteger } from '../database/safe-integer.ts';
import type { OutboxTables } from '../outbox/outbox.tables.ts';

export interface OutboxBacklog {
  readonly pending: number;
  readonly oldestSeconds: number;
}

/** Lo que falta enviar. Si el más antiguo envejece, la publicación se detuvo. */
export async function readOutboxBacklog(database: Database, now: Date): Promise<OutboxBacklog> {
  const row = await database
    .$extendTables<OutboxTables>()
    .selectFrom('outbox_events')
    .select((eb) => [eb.fn.countAll<string>().as('pending'), eb.fn.min<Date | null>('occurred_at').as('oldest')])
    .where('published_at', 'is', null)
    .executeTakeFirstOrThrow();
  // La hora del evento la puso quizá otra copia, con su reloj un poco adelantado: la edad no baja de cero.
  const oldestSeconds = row.oldest === null ? 0 : Math.max(0, (now.getTime() - row.oldest.getTime()) / 1000);
  return { pending: toSafeInteger(row.pending), oldestSeconds };
}
