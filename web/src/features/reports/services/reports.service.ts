import type { ApiFile } from '../../../shared/services/http-client.ts';
import { requestPrivateApi, requestPrivateFile } from '../../accounts/index.ts';
import { reportListSchema, reportSchema } from '../schemas/report-answers.schema.ts';
import type { Report } from '../types/report.ts';
import { toReport } from './report.mapper.ts';

/** El último que se pidió, en cualquier estado, o `null` si todavía no hay ninguno (FR-18). */
export async function fetchLatestReport(signal: AbortSignal): Promise<Report | null> {
  const path = '/reports?limit=1';
  const { items } = await requestPrivateApi({ method: 'GET', path, schema: reportListSchema, signal });
  return items[0] === undefined ? null : toReport(items[0]);
}

/** Si ya hay uno en marcha, la API devuelve ese mismo (BR-07). Las fechas del CSV van en la zona horaria que se dé. */
export async function requestReport(timeZone: string): Promise<Report> {
  const request = { method: 'POST', path: '/reports', body: { timeZone }, schema: reportSchema } as const;
  return toReport(await requestPrivateApi(request));
}

export function fetchReportCsv(id: string): Promise<ApiFile | undefined> {
  return requestPrivateFile({ method: 'GET', path: `/reports/${encodeURIComponent(id)}/file?format=csv` });
}
