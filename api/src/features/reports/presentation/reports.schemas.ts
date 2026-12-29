import { z } from 'zod';
import { parsedText } from '../../../core/http/parsed-text.ts';
import { REPORT_FORMATS } from '../application/reports.ports.ts';
import type { ReportView } from '../application/view-reports.ts';
import { REPORT_FAILURE_CODES, type ReportId, type ReportResult } from '../domain/report.ts';
import { parseTimeZone, TIME_ZONE_MAX_LENGTH } from '../domain/time-zone.ts';

const MAX_REPORTS = 20;

export const requestReportBody = z
  .strictObject({
    timeZone: parsedText(parseTimeZone, {
      description: 'La de quien lo pide. Las fechas del CSV van en esa hora',
      maxLength: TIME_ZONE_MAX_LENGTH,
      example: 'America/Lima',
    }),
  })
  .meta({ id: 'ReportRequest' });

export const reportParams = z.object({
  id: z
    .uuid()
    .toLowerCase()
    .transform((id) => id as ReportId),
});

export const listReportsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(MAX_REPORTS).default(1),
});

export const reportFileQuery = z.strictObject({ format: z.enum(REPORT_FORMATS) });

const instant = z.iso.datetime();
const count = z.int().min(0);

const resultResponse = z
  .object({
    total: count,
    pending: count,
    inProgress: count,
    completed: count,
    averageResolutionSeconds: count
      .nullable()
      .meta({ description: 'Desde que se crea hasta que se completa. `null` si no hay completadas' }),
    slowest: z
      .array(z.object({ taskId: z.uuid(), title: z.string(), resolutionSeconds: count }))
      .meta({ description: 'Las 20 que más tardaron, de mayor a menor. El CSV las trae todas' }),
  })
  .meta({ id: 'ReportResult' });

const requested = {
  id: z.uuid(),
  requestedAt: instant,
  correlationId: z.uuid().meta({ description: 'Une este reporte con los registros de todos los servicios' }),
};

/** Cada estado trae solo lo suyo: quien lo recibe no tiene que adivinar qué campos vienen vacíos. */
export const reportResponse = z
  .discriminatedUnion('status', [
    z.object({
      status: z.literal('in_progress'),
      ...requested,
      expiresAt: instant.meta({ description: 'Si a esta hora no está listo, figura como fallido' }),
    }),
    z.object({
      status: z.literal('ready'),
      ...requested,
      calculatedAt: instant,
      readyAt: instant,
      result: resultResponse,
      changedTasks: count.meta({ description: 'Cuántas tareas cambiaron después de este reporte' }),
    }),
    z.object({
      status: z.literal('failed'),
      ...requested,
      failedAt: instant,
      failureCode: z.enum(REPORT_FAILURE_CODES),
    }),
  ])
  .meta({ id: 'Report' });

export const reportListResponse = z
  .object({ items: z.array(reportResponse).meta({ description: 'Del más nuevo al más antiguo' }) })
  .meta({ id: 'ReportList' });

function toResultResponse({ counts, averageResolutionSeconds, slowest }: ReportResult): z.infer<typeof resultResponse> {
  const { pending, inProgress, completed } = counts;
  return { total: pending + inProgress + completed, ...counts, averageResolutionSeconds, slowest: [...slowest] };
}

export function toReportResponse({ report, changedTasks }: ReportView): z.infer<typeof reportResponse> {
  const { id, correlationId } = report;
  const common = { id, correlationId, requestedAt: report.requestedAt.toISOString() };
  switch (report.status) {
    case 'in_progress':
      return { status: report.status, ...common, expiresAt: report.expiresAt.toISOString() };
    case 'ready':
      return {
        status: report.status,
        ...common,
        calculatedAt: report.calculatedAt.toISOString(),
        readyAt: report.readyAt.toISOString(),
        result: toResultResponse(report.result),
        changedTasks: changedTasks ?? 0,
      };
    case 'failed':
      return {
        status: report.status,
        ...common,
        failedAt: report.failedAt.toISOString(),
        failureCode: report.failureCode,
      };
  }
}
