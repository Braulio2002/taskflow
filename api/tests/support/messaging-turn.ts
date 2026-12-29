import { Client } from 'pg';
import { inject } from 'vitest';

/** Lo que puede esperar un archivo mientras otro termina. */
export const MESSAGING_TURN_TIMEOUT_MS = 90_000;

/**
 * Las colas y el turno de publicar son los mismos para todas las pruebas, y los archivos corren a la vez. Los que los
 * usan van de a uno: `beforeAll(takeMessagingTurn, MESSAGING_TURN_TIMEOUT_MS)`. El turno se devuelve solo al final.
 */
export async function takeMessagingTurn(): Promise<() => Promise<void>> {
  const { name: database, ...connection } = inject('database');
  const client = new Client({ ...connection, database });
  await client.connect();
  await client.query('SET statement_timeout = 0');
  await client.query('SET lock_timeout = 0');
  await client.query("SELECT pg_advisory_lock(hashtext('taskflow tests: messaging'))");
  return async () => client.end();
}
