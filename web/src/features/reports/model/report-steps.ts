import type { FailedReport, ReadyReport, ReportInProgress } from '../types/report.ts';

const MS_PER_SECOND = 1000;

/** Una parte del camino de un reporte, con la hora en que terminó si ya terminó (FR-13). */
export type ReportStep =
  | { readonly kind: 'requested' | 'ready'; readonly at: Date }
  | { readonly kind: 'calculated'; readonly at: Date; readonly reviewedTasks: number }
  /** `unansweredSeconds` solo si falló porque nadie respondió a tiempo. */
  | { readonly kind: 'not-calculated'; readonly at: Date; readonly unansweredSeconds: number | undefined }
  | { readonly kind: 'calculating' | 'not-ready' };

export function toSteps(report: ReportInProgress | ReadyReport | FailedReport): readonly ReportStep[] {
  const requested = { kind: 'requested', at: report.requestedAt } as const;
  switch (report.status) {
    case 'in_progress':
      return [requested, { kind: 'calculating' }, { kind: 'not-ready' }];
    case 'ready':
      return [
        requested,
        { kind: 'calculated', at: report.calculatedAt, reviewedTasks: report.result.total },
        { kind: 'ready', at: report.readyAt },
      ];
    case 'failed':
      return [
        requested,
        { kind: 'not-calculated', at: report.failedAt, unansweredSeconds: toUnansweredSeconds(report) },
        { kind: 'not-ready' },
      ];
  }
}

function toUnansweredSeconds({ failureCode, requestedAt, failedAt }: FailedReport): number | undefined {
  if (failureCode !== 'REPORT_TIMED_OUT') return undefined;
  return Math.round((failedAt.getTime() - requestedAt.getTime()) / MS_PER_SECOND);
}
