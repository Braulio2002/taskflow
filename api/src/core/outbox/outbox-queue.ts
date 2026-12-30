import { sql, type Kysely } from 'kysely';
import type { JsonObject } from '../../shared/application/event-recorder.ts';
import type { Database } from '../database/database.ts';
import { toSafeInteger } from '../database/safe-integer.ts';
import type { OutboxTables } from './outbox.tables.ts';

/** Un evento guardado que RabbitMQ todavía no confirmó. */
export interface PendingEvent {
  readonly outboxId: string;
  readonly id: string;
  readonly type: string;
  readonly ownerId: string;
  readonly sequence: number;
  readonly correlationId: string;
  readonly causationId: string | null;
  readonly occurredAt: Date;
  readonly data: JsonObject;
}

// Identifica el turno de publicar entre todas las copias de la API. Es un número cualquiera que nadie más usa.
const PUBLISHER_LOCK = 7_301_202_601;

const BATCH_SIZE = 100;

/** La tabla de salida vista por quien publica. Usa siempre la misma conexión, porque el turno le pertenece a ella. */
export class OutboxQueue {
  readonly #connection: Kysely<OutboxTables>;

  constructor(connection: Database) {
    this.#connection = connection.$extendTables<OutboxTables>();
  }

  /** Si la conexión se cae, PostgreSQL suelta el turno y otra copia lo toma (ADR 0002). */
  async takeTurn(): Promise<boolean> {
    const { rows } = await sql<{ taken: boolean }>`
      SELECT pg_try_advisory_lock(${PUBLISHER_LOCK}) AS taken`.execute(this.#connection);
    return rows[0]?.taken === true;
  }

  async leaveTurn(): Promise<void> {
    await sql`SELECT pg_advisory_unlock(${PUBLISHER_LOCK})`.execute(this.#connection);
  }

  /**
   * Los más antiguos primero. Dos personas pueden confirmar sus cambios en otro orden que el de `id`, pero los de una
   * misma persona no: cada uno esperó a que terminara el anterior.
   */
  async next(exceptOwners: readonly string[]): Promise<PendingEvent[]> {
    const rows = await this.#connection
      .selectFrom('outbox_events')
      .select(['id', 'event_id', 'event_type', 'user_id', 'sequence', 'correlation_id', 'causation_id', 'occurred_at'])
      .select((eb) => eb.ref('payload').$notNull().as('payload'))
      .where('published_at', 'is', null)
      // Una sola lista como parámetro: con un parámetro por persona, PostgreSQL tiene un tope.
      .where(sql<boolean>`user_id <> ALL(${exceptOwners}::uuid[])`)
      .orderBy('id')
      .limit(BATCH_SIZE)
      .execute();
    return rows.map((row) => ({
      outboxId: row.id,
      id: row.event_id,
      type: row.event_type,
      ownerId: row.user_id,
      sequence: toSafeInteger(row.sequence),
      correlationId: row.correlation_id,
      causationId: row.causation_id,
      occurredAt: row.occurred_at,
      data: row.payload,
    }));
  }

  /** Su contenido se borra aquí, porque lleva títulos. Queda el registro de que salieron. */
  async markAsPublished(events: readonly PendingEvent[], now: Date): Promise<void> {
    const outboxIds = events.map(({ outboxId }) => outboxId);
    await this.#connection
      .updateTable('outbox_events')
      .set({ published_at: now, payload: null })
      .where(sql<boolean>`id = ANY(${outboxIds}::bigint[])`)
      .execute();
  }
}
