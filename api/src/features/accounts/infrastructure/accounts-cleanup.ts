import { sql } from 'kysely';
import { deleteInBatches, type Cleanup } from '../../../core/database/delete-in-batches.ts';

/** Las que vencieron o se cerraron. Sus tokens se borran con ellas. */
export function deleteSessionsEndedBefore(cleanup: Cleanup, limit: Date): Promise<number> {
  return deleteInBatches(
    cleanup,
    (batchSize) => sql`
      DELETE FROM sessions
      WHERE id IN (SELECT id FROM sessions WHERE least(expires_at, revoked_at) < ${limit} LIMIT ${batchSize})`,
  );
}

/** Los fallos de ingreso cuentan durante cinco minutos: uno de otro día no sirve para nada. */
export function deleteSignInAttemptsBefore(cleanup: Cleanup, limit: Date): Promise<number> {
  return deleteInBatches(
    cleanup,
    (batchSize) => sql`
      DELETE FROM sign_in_attempts
      WHERE attempt_key IN (
        SELECT attempt_key FROM sign_in_attempts WHERE window_started_at < ${limit} LIMIT ${batchSize}
      )`,
  );
}
