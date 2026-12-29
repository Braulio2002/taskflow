import type { Branded } from '../../../shared/domain/branded.ts';
import type { TimeZone } from './time-zone.ts';

export type ReportId = Branded<string, 'ReportId'>;

/** FR-15: lo que se espera al worker. */
const REPORT_TIMEOUT_MS = 30_000;

interface SlowTask {
  readonly taskId: string;
  readonly title: string;
  readonly resolutionSeconds: number;
}

/** Lo que calculó el worker. */
export interface ReportResult {
  readonly counts: { readonly pending: number; readonly inProgress: number; readonly completed: number };
  readonly averageResolutionSeconds: number | null;
  /** BR-05: las que más tardaron, de mayor a menor. */
  readonly slowest: readonly SlowTask[];
}

export const REPORT_FAILURE_CODES = ['REPORT_TIMED_OUT', 'GENERATION_FAILED', 'COPY_INCOMPLETE'] as const;
export type ReportFailureCode = (typeof REPORT_FAILURE_CODES)[number];

/** Lo que se pidió. */
export interface ReportRequest {
  readonly id: ReportId;
  readonly timeZone: TimeZone;
  readonly correlationId: string;
  readonly requestedAt: Date;
  readonly expiresAt: Date;
  /** El número de su pedido: el reporte incluye todos los cambios anteriores (ADR 0003). */
  readonly sequence: number;
  /** Cuándo se le envió al worker una copia completa, si hizo falta. */
  readonly snapshotSentAt: Date | null;
}

/** En qué quedó. Un reporte listo y fallido a la vez no se puede ni escribir. */
export type ReportOutcome =
  | { readonly status: 'in_progress' }
  | { readonly status: 'ready'; readonly calculatedAt: Date; readonly readyAt: Date; readonly result: ReportResult }
  | { readonly status: 'failed'; readonly failedAt: Date; readonly failureCode: ReportFailureCode };

export type Report = ReportRequest & ReportOutcome;
export type InProgressReport = ReportRequest & Extract<ReportOutcome, { status: 'in_progress' }>;

export function expiryOf(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + REPORT_TIMEOUT_MS);
}

/** Recibe la hora límite ya calculada: es la misma que se le avisó al worker al conseguir el número. */
export function requestReport(request: Omit<ReportRequest, 'snapshotSentAt'>): InProgressReport {
  return { ...request, snapshotSentAt: null, status: 'in_progress' };
}

function requestOf(report: Report): ReportRequest {
  const { id, timeZone, correlationId, requestedAt, expiresAt, sequence, snapshotSentAt } = report;
  return { id, timeZone, correlationId, requestedAt, expiresAt, sequence, snapshotSentAt };
}

/** FR-15: nadie tiene que avisar que se acabó el tiempo. Lo dice la hora, cada vez que alguien lo mira. */
export function atTime(report: Report, now: Date): Report {
  if (report.status !== 'in_progress' || now < report.expiresAt) return report;
  return { ...requestOf(report), status: 'failed', failedAt: report.expiresAt, failureCode: 'REPORT_TIMED_OUT' };
}

/** Una respuesta a un pedido anterior es un aviso repetido: ese pedido ya se contestó (ADR 0003). */
export function isWaitingFor(report: Report, requestSequence: number): report is InProgressReport {
  return report.status === 'in_progress' && report.sequence === requestSequence;
}

/** Un resultado sirve también si el reporte ya figuraba como fallido: tarde, pero es el que la persona pidió. */
export function acceptsResultOf(report: Report, requestSequence: number): boolean {
  return report.status !== 'ready' && report.sequence === requestSequence;
}

export function completeReport(
  report: Report,
  result: ReportResult,
  times: { calculatedAt: Date; readyAt: Date },
): Report {
  return { ...requestOf(report), ...times, status: 'ready', result };
}

export function failReport(report: Report, failureCode: ReportFailureCode, failedAt: Date): Report {
  return { ...requestOf(report), status: 'failed', failedAt, failureCode };
}

/** Después de enviar la copia, el pedido se repite con un número nuevo, posterior a todas sus partes. */
export function repeatRequest(report: InProgressReport, sequence: number, snapshotSentAt: Date): InProgressReport {
  return { ...report, sequence, snapshotSentAt };
}
