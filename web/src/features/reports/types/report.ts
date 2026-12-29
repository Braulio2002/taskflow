interface RequestedReport {
  readonly id: string;
  readonly requestedAt: Date;
  /** Une el reporte con los registros de todos los servicios. */
  readonly correlationId: string;
}

export interface ReportInProgress extends RequestedReport {
  readonly status: 'in_progress';
  /** Si a esta hora no está listo, figura como fallido. */
  readonly expiresAt: Date;
}

export interface ReadyReport extends RequestedReport {
  readonly status: 'ready';
  readonly calculatedAt: Date;
  readonly readyAt: Date;
  readonly result: ReportResult;
  /** Cuántas tareas cambiaron desde que se pidió (BR-06). */
  readonly changedTasks: number;
}

export interface FailedReport extends RequestedReport {
  readonly status: 'failed';
  readonly failedAt: Date;
  readonly failureCode: ReportFailureCode;
}

export type Report = ReportInProgress | ReadyReport | FailedReport;

export type ReportFailureCode = 'REPORT_TIMED_OUT' | 'GENERATION_FAILED' | 'COPY_INCOMPLETE';

export interface ReportResult {
  readonly total: number;
  readonly pending: number;
  readonly inProgress: number;
  readonly completed: number;
  /** Sin tareas completadas no hay promedio (BR-08). */
  readonly averageMs: number | undefined;
  /** Las que más tardaron, de mayor a menor. La API manda 20 como máximo (BR-05). */
  readonly slowest: readonly SlowTask[];
}

interface SlowTask {
  readonly id: string;
  readonly title: string;
  readonly resolutionMs: number;
}
