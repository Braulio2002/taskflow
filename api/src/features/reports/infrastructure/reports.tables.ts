import type { Kysely } from 'kysely';
import type { ReportFailureCode, ReportResult } from '../domain/report.ts';

/** Las tablas y columnas que usa esta feature. Ninguna otra las ve. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Kysely no acepta una interface aquí
export type ReportsTables = {
  reports: {
    id: string;
    user_id: string;
    time_zone: string;
    correlation_id: string;
    // `bigint` llega como texto: un número de JavaScript no los representa todos.
    sequence: string;
    requested_at: Date;
    expires_at: Date;
    snapshot_sent_at: Date | null;
    calculated_at: Date | null;
    ready_at: Date | null;
    failed_at: Date | null;
    failure_code: ReportFailureCode | null;
    result: ReportResult | null;
  };
};

export type ReportsDatabase = Kysely<ReportsTables>;
