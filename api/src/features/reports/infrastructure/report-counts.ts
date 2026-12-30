import { sql } from 'kysely';
import type { Database } from '../../../core/database/database.ts';
import { toSafeInteger } from '../../../core/database/safe-integer.ts';
import type { ReportOutcome } from '../domain/report.ts';

type Outcome = ReportOutcome['status'];

/**
 * Cuántos reportes pedidos en un periodo quedaron en cada estado, de todas las personas y sin datos de nadie.
 * Para medir el objetivo, «listo» es listo antes de su plazo (FR-15): uno que llegó tarde cuenta como fallido.
 */
export async function countRecentReports(
  database: Database,
  { since, now }: { readonly since: Date; readonly now: Date },
): Promise<Record<Outcome, number>> {
  const { rows } = await sql<{ outcome: Outcome; total: string }>`
    SELECT CASE
        WHEN ready_at < expires_at THEN 'ready'
        WHEN ready_at IS NOT NULL OR failed_at IS NOT NULL OR expires_at <= ${now} THEN 'failed'
        ELSE 'in_progress'
      END AS outcome, count(*) AS total
    FROM reports
    WHERE requested_at > ${since}
    GROUP BY outcome`.execute(database);
  const counts = { ready: 0, failed: 0, in_progress: 0 };
  for (const { outcome, total } of rows) counts[outcome] = toSafeInteger(total);
  return counts;
}
