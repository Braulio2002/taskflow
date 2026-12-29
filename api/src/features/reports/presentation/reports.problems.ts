import type { ProblemDefinition } from '../../../core/http/problem.ts';
import type { ReportsError } from '../domain/reports.errors.ts';

/** Con qué responde cada error de esta feature. Si se agrega uno y falta aquí, no compila. */
export const reportsProblems = {
  REPORT_NOT_FOUND: { status: 404, title: 'The report does not exist' },
  REPORT_NOT_READY: { status: 409, title: 'The report has no files because it is not ready' },
  REPORT_FILE_GONE: { status: 410, title: 'The file of the report is no longer available' },
  TOO_MANY_REPORTS: { status: 429, title: 'Too many reports in the last hour' },
} as const satisfies Record<ReportsError['code'], ProblemDefinition>;
