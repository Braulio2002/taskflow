import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { atTime, type Report } from '../domain/report.ts';
import type { ReportReader } from './reports.ports.ts';

/** Un reporte como se ve ahora mismo. */
export interface ReportView {
  readonly report: Report;
  /** FR-16: solo tiene sentido en uno que está listo. */
  readonly changedTasks: number | null;
}

export async function viewReport(
  { reader, clock }: { readonly reader: ReportReader; readonly clock: Clock },
  ownerId: UserId,
  stored: Report,
): Promise<ReportView> {
  const report = atTime(stored, clock.now());
  if (report.status !== 'ready') return { report, changedTasks: null };
  return { report, changedTasks: await reader.countChangedTasks(ownerId, report.sequence) };
}
