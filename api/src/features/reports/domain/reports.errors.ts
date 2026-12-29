import { DomainError } from '../../../shared/domain/domain-error.ts';

/** No existe o es de otra persona: se responde lo mismo (FR-11). */
export class ReportNotFoundError extends DomainError {
  readonly code = 'REPORT_NOT_FOUND';

  constructor() {
    super('The report does not exist');
  }
}

export class ReportNotReadyError extends DomainError {
  readonly code = 'REPORT_NOT_READY';

  constructor() {
    super('The report has no files because it is not ready');
  }
}

/** El reporte se generó, pero su archivo ya no está. Se puede generar otro. */
export class ReportFileGoneError extends DomainError {
  readonly code = 'REPORT_FILE_GONE';

  constructor() {
    super('The file of the report is no longer available');
  }
}

export class TooManyReportsError extends DomainError {
  readonly code = 'TOO_MANY_REPORTS';
  override readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Too many reports in the last hour');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type ReportsError = ReportNotFoundError | ReportNotReadyError | ReportFileGoneError | TooManyReportsError;
