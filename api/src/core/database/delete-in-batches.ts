import type { RawBuilder } from 'kysely';
import type { Database } from './database.ts';

export interface Cleanup {
  readonly database: Database;
  /** Lo que falte se borra en la próxima limpieza. */
  readonly stopping: AbortSignal;
}

export const BATCH_SIZE = 1000;

/** Borra de a pocos: una sola orden con muchas filas podría pasar del tiempo límite y no borrar ninguna. */
export async function deleteInBatches(
  { database, stopping }: Cleanup,
  deleteUpTo: (batchSize: number) => RawBuilder<unknown>,
): Promise<number> {
  let total = 0;
  let deleted: number;
  do {
    const { numAffectedRows = 0n } = await deleteUpTo(BATCH_SIZE).execute(database);
    deleted = Number(numAffectedRows);
    total += deleted;
  } while (deleted === BATCH_SIZE && !stopping.aborted);
  return total;
}
