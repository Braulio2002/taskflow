import { sql } from 'kysely';
import { deleteInBatches, type Cleanup } from '../../../core/database/delete-in-batches.ts';

/** Pasado ese tiempo ya nadie reintenta el envío, y la clave se puede volver a usar. */
export function deleteIdempotencyKeysBefore(cleanup: Cleanup, limit: Date): Promise<number> {
  return deleteInBatches(
    cleanup,
    (batchSize) => sql`
      DELETE FROM idempotency_keys
      WHERE (user_id, idempotency_key) IN (
        SELECT user_id, idempotency_key FROM idempotency_keys WHERE created_at < ${limit} LIMIT ${batchSize}
      )`,
  );
}
