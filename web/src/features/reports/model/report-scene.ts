import type { FailedReport, ReadyReport, Report, ReportInProgress } from '../types/report.ts';

/** Lo que se ve en la página: un reporte, o por qué no hay uno. */
export type ReportScene =
  | { readonly kind: 'loading' | 'load-failed' | 'none' | 'no-tasks' }
  | { readonly kind: 'generating'; readonly report: ReportInProgress }
  | { readonly kind: 'ready'; readonly report: ReadyReport }
  | { readonly kind: 'failed'; readonly report: FailedReport };

/** Un reporte sin tareas no tiene nada que mostrar. Si ya se creó alguna, falta pedir otro. */
export function toScene(report: Report | null): ReportScene {
  switch (report?.status) {
    case undefined:
      return { kind: 'none' };
    case 'in_progress':
      return { kind: 'generating', report };
    case 'failed':
      return { kind: 'failed', report };
    case 'ready':
      if (report.result.total > 0) return { kind: 'ready', report };
      return { kind: report.changedTasks > 0 ? 'none' : 'no-tasks' };
  }
}
