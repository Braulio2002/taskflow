import type { Kysely } from 'kysely';
import type { EventRecorder, NewEvent } from '../../shared/application/event-recorder.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';
import { UnauthenticatedError } from '../../shared/domain/unauthenticated.error.ts';
import type { UserId } from '../../shared/domain/user-id.ts';
import type { Database } from '../database/database.ts';
import { toSafeInteger } from '../database/safe-integer.ts';
import { requestContext } from '../logging/request-context.ts';
import type { OutboxTables } from './outbox.tables.ts';

/** Solo se obtiene al bloquear a la persona, así que nadie puede numerar un evento sin tener su turno (ADR 0003). */
export class KyselyEventRecorder implements EventRecorder {
  readonly #database: Kysely<OutboxTables>;
  readonly #ownerId: UserId;
  readonly #ids: IdGenerator;

  private constructor(database: Kysely<OutboxTables>, ownerId: UserId, ids: IdGenerator) {
    this.#database = database;
    this.#ownerId = ownerId;
    this.#ids = ids;
  }

  /** El bloqueo dura lo que dure la transacción. */
  static async lockOwner(transaction: Database, ownerId: UserId, ids: IdGenerator): Promise<KyselyEventRecorder> {
    const database = transaction.$extendTables<OutboxTables>();
    const owner = await database
      .selectFrom('users')
      .select('id')
      .where('id', '=', ownerId)
      .forNoKeyUpdate()
      .executeTakeFirst();
    // Un token sigue vivo unos minutos después de que se elimina su cuenta.
    if (owner === undefined) throw new UnauthenticatedError();
    return new KyselyEventRecorder(database, ownerId, ids);
  }

  /** El número se suma en la misma transacción: si no se guarda el cambio, tampoco se gasta. */
  async record({ type, taskId, data, occurredAt }: NewEvent): Promise<number> {
    const eventId = this.#ids.next();
    const context = requestContext.getStore();
    const { last_sequence: sequence } = await this.#database
      .updateTable('users')
      .set((eb) => ({ last_sequence: eb('last_sequence', '+', '1') }))
      .where('id', '=', this.#ownerId)
      .returning('last_sequence')
      .executeTakeFirstOrThrow();
    await this.#database
      .insertInto('outbox_events')
      .values({
        event_id: eventId,
        user_id: this.#ownerId,
        sequence,
        event_type: type,
        task_id: taskId,
        payload: data,
        correlation_id: context?.correlationId ?? eventId,
        causation_id: context?.causationId ?? null,
        occurred_at: occurredAt,
      })
      .execute();
    return toSafeInteger(sequence);
  }
}
