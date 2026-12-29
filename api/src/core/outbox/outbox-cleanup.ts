import { sql } from 'kysely';
import { deleteInBatches, type Cleanup } from '../database/delete-in-batches.ts';

/** Solo los que ya salieron. Uno que sigue esperando no se borra nunca, por antiguo que sea. */
export function deletePublishedEventsBefore(cleanup: Cleanup, limit: Date): Promise<number> {
  return deleteInBatches(
    cleanup,
    (batchSize) => sql`
      DELETE FROM outbox_events
      WHERE id IN (SELECT id FROM outbox_events WHERE published_at < ${limit} LIMIT ${batchSize})`,
  );
}
