import type { Generated } from 'kysely';
import type { JsonObject } from '../../shared/application/event-recorder.ts';

/** Lo que hace falta para numerar y publicar los eventos. De `users` solo se ve el contador. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Kysely no acepta una interface aquí
export type OutboxTables = {
  users: {
    id: string;
    // `bigint` llega como texto: un número de JavaScript no los representa todos.
    last_sequence: string;
  };
  outbox_events: {
    id: Generated<string>;
    event_id: string;
    user_id: string;
    sequence: string;
    event_type: string;
    task_id: string | null;
    payload: JsonObject | null;
    correlation_id: string;
    causation_id: string | null;
    occurred_at: Date;
    published_at: Date | null;
  };
};
