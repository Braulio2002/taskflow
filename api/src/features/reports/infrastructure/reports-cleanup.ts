import { sql } from 'kysely';
import { deleteInBatches, type Cleanup } from '../../../core/database/delete-in-batches.ts';

/** Los reportes duran lo mismo que sus archivos, que borra el worker. */
export function deleteReportsBefore(cleanup: Cleanup, limit: Date): Promise<number> {
  return deleteInBatches(
    cleanup,
    (batchSize) => sql`
      DELETE FROM reports WHERE id IN (SELECT id FROM reports WHERE requested_at < ${limit} LIMIT ${batchSize})`,
  );
}
