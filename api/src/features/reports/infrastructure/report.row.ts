import type { Selectable } from 'kysely';
import { toSafeInteger } from '../../../core/database/safe-integer.ts';
import type { Report, ReportId, ReportOutcome } from '../domain/report.ts';
import type { TimeZone } from '../domain/time-zone.ts';
import type { ReportsTables } from './reports.tables.ts';

type ReportRow = Omit<Selectable<ReportsTables['reports']>, 'user_id'>;

export const REPORT_COLUMNS = [
  'id',
  'time_zone',
  'correlation_id',
  'sequence',
  'requested_at',
  'expires_at',
  'snapshot_sent_at',
  'calculated_at',
  'ready_at',
  'failed_at',
  'failure_code',
  'result',
] as const satisfies readonly (keyof ReportRow)[];

/** Las restricciones de la tabla garantizan que las columnas de cada desenlace vienen juntas o no vienen. */
function toOutcome(row: ReportRow): ReportOutcome {
  if (row.ready_at && row.calculated_at && row.result) {
    return { status: 'ready', calculatedAt: row.calculated_at, readyAt: row.ready_at, result: row.result };
  }
  if (row.failed_at && row.failure_code) {
    return { status: 'failed', failedAt: row.failed_at, failureCode: row.failure_code };
  }
  return { status: 'in_progress' };
}

export function toReport(row: ReportRow): Report {
  return {
    id: row.id as ReportId,
    timeZone: row.time_zone as TimeZone,
    correlationId: row.correlation_id,
    sequence: toSafeInteger(row.sequence),
    requestedAt: row.requested_at,
    expiresAt: row.expires_at,
    snapshotSentAt: row.snapshot_sent_at,
    ...toOutcome(row),
  };
}

const NO_OUTCOME = { calculated_at: null, ready_at: null, result: null, failed_at: null, failure_code: null };

function outcomeColumns(report: Report): Pick<ReportRow, keyof typeof NO_OUTCOME> {
  switch (report.status) {
    case 'in_progress':
      return NO_OUTCOME;
    case 'ready':
      return { ...NO_OUTCOME, calculated_at: report.calculatedAt, ready_at: report.readyAt, result: report.result };
    case 'failed':
      return { ...NO_OUTCOME, failed_at: report.failedAt, failure_code: report.failureCode };
  }
}

export function toRow(report: Report): ReportRow {
  return {
    id: report.id,
    time_zone: report.timeZone,
    correlation_id: report.correlationId,
    sequence: String(report.sequence),
    requested_at: report.requestedAt,
    expires_at: report.expiresAt,
    snapshot_sent_at: report.snapshotSentAt,
    ...outcomeColumns(report),
  };
}
