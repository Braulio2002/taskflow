import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { privateProblems, privateRoute, userIdOf } from '../../../core/http/private-area.ts';
import { httpProblems, inputProblems, jsonResponse, problemResponses } from '../../../core/http/problem.ts';
import type { GetReport } from '../application/get-report.use-case.ts';
import type { ListReports } from '../application/list-reports.use-case.ts';
import type { OpenReportFile } from '../application/open-report-file.use-case.ts';
import type { ReportFormat } from '../application/reports.ports.ts';
import type { RequestReport } from '../application/request-report.use-case.ts';
import type { Report } from '../domain/report.ts';
import { reportsProblems } from './reports.problems.ts';
import {
  listReportsQuery,
  reportFileQuery,
  reportListResponse,
  reportParams,
  reportResponse,
  requestReportBody,
  toReportResponse,
} from './reports.schemas.ts';

export interface ReportsRoutesOptions {
  readonly requestReport: RequestReport;
  readonly listReports: ListReports;
  readonly getReport: GetReport;
  readonly openReportFile: OpenReportFile;
}

type Server = Parameters<FastifyPluginAsyncZod>[0];

const common = { tags: ['Reportes'], ...privateRoute };
const { VALIDATION_FAILED } = httpProblems;
const { REPORT_NOT_FOUND, REPORT_NOT_READY, REPORT_FILE_GONE, TOO_MANY_REPORTS } = reportsProblems;

const CONTENT_TYPES: Record<ReportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
};

export const reportsRoutes: FastifyPluginAsyncZod<ReportsRoutesOptions> = async (server, options) => {
  addRequestReport(server, options);
  addListReports(server, options);
  addGetReport(server, options);
  addDownloadReport(server, options);
};

function addRequestReport(server: Server, { requestReport }: ReportsRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'requestReport',
    summary: 'Pedir un reporte, o seguir el que ya está en marcha',
    body: requestReportBody,
    response: {
      202: jsonResponse('Se está generando. `Location` dice dónde preguntar cómo va', reportResponse),
      ...problemResponses({ ...inputProblems, TOO_MANY_REPORTS, ...privateProblems }),
    },
  };
  server.post('/reports', { schema }, async (request, reply) => {
    const { timeZone } = request.body;
    const report = await requestReport.execute({
      ownerId: userIdOf(request),
      timeZone,
      correlationId: request.id,
    });
    return reply
      .code(202)
      .header('location', `/api/v1/reports/${report.id}`)
      .send(toReportResponse({ report, changedTasks: null }));
  });
}

function addListReports(server: Server, { listReports }: ReportsRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'listReports',
    summary: 'Ver los últimos reportes',
    querystring: listReportsQuery,
    response: {
      200: jsonResponse('Los más nuevos', reportListResponse),
      ...problemResponses({ VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.get('/reports', { schema }, async (request) => {
    const views = await listReports.execute(userIdOf(request), request.query.limit);
    return { items: views.map(toReportResponse) };
  });
}

function addGetReport(server: Server, { getReport }: ReportsRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'getReport',
    summary: 'Ver cómo va un reporte, o su resultado',
    params: reportParams,
    response: {
      200: jsonResponse('El reporte', reportResponse),
      ...problemResponses({ REPORT_NOT_FOUND, VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.get('/reports/:id', { schema }, async (request) =>
    toReportResponse(await getReport.execute(userIdOf(request), request.params.id)),
  );
}

function addDownloadReport(server: Server, { openReportFile }: ReportsRoutesOptions): void {
  const file = z.string().meta({ format: 'binary' });
  const schema = {
    ...common,
    operationId: 'downloadReport',
    summary: 'Descargar el archivo de un reporte listo',
    params: reportParams,
    querystring: reportFileQuery,
    response: {
      200: {
        description: 'El archivo, con todas las tareas',
        content: { 'text/csv': { schema: file }, 'application/json': { schema: file } },
      },
      ...problemResponses({
        REPORT_NOT_FOUND,
        REPORT_NOT_READY,
        REPORT_FILE_GONE,
        VALIDATION_FAILED,
        ...privateProblems,
      }),
    },
  };
  server.get('/reports/:id/file', { schema }, async (request, reply) => {
    const { format } = request.query;
    const { report, file: content } = await openReportFile.execute(userIdOf(request), request.params.id, format);
    const body = Readable.from(content.content, { objectMode: false });
    // Si la persona se fue antes de recibir algo, Fastify cierra `body` sin haberlo empezado a leer.
    body.once('close', () => {
      content.content.destroy();
    });
    const answer: FastifyReply = reply;
    return answer
      .type(CONTENT_TYPES[format])
      .header('content-length', content.size)
      .header('content-disposition', `attachment; filename="${fileNameOf(report, format)}"`)
      .send(body);
  });
}

/** Con la fecha en que se pidió, en la hora de quien lo pidió: «reporte-2026-12-29.csv». */
function fileNameOf({ requestedAt, timeZone }: Report, format: ReportFormat): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(requestedAt)
    .map(({ type, value }) => [type, value] as const);
  const { year, month, day } = Object.fromEntries(parts);
  return `reporte-${String(year)}-${String(month)}-${String(day)}.${format}`;
}
