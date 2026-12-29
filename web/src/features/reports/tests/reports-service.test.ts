import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test } from 'vitest';
import { api, marisol, sessionOf } from '../../../tests/api.ts';
import { schemaOf } from '../../../tests/contract.ts';
import {
  failedReport,
  inProgressReport,
  latest,
  noneCompleted,
  readyReport,
  REPORT_FILE,
  reportCsv,
  reportId,
  REPORTS,
  serveReports,
} from '../../../tests/reports-api.ts';
import { taskId } from '../../../tests/tasks-api.ts';
import { sessionStore } from '../../accounts/index.ts';
import { fetchLatestReport, fetchReportCsv, requestReport } from '../services/reports.service.ts';

const { signal } = new AbortController();
const HOUR_MS = 3_600_000;
const base = {
  id: reportId(1),
  correlationId: '2b8e40d7-0d4e-4b6a-8c1f-5e2d3a4b5c6d',
  requestedAt: new Date('2026-12-28T14:20:00.000Z'),
};

beforeEach(() => {
  sessionStore.open(sessionOf(marisol));
});

describe('FR-18 the last report', () => {
  test('is the only one that is asked for', async () => {
    let query = '';
    api.use(
      http.get(REPORTS, ({ request }) => {
        query = new URL(request.url).search;
        return latest();
      }),
    );

    await expect(fetchLatestReport(signal)).resolves.toBeNull();

    expect(query).toBe('?limit=1');
  });

  test('in progress says until when it can be ready', async () => {
    serveReports(inProgressReport());

    await expect(fetchLatestReport(signal)).resolves.toEqual({
      ...base,
      status: 'in_progress',
      expiresAt: new Date('2026-12-28T14:20:30.000Z'),
    });
  });
});

describe('FR-14 the last report when it is ready', () => {
  test('FR-14 ready brings its result, with the times in milliseconds', async () => {
    serveReports(readyReport(1, { changedTasks: 2 }));

    await expect(fetchLatestReport(signal)).resolves.toEqual({
      ...base,
      status: 'ready',
      calculatedAt: new Date('2026-12-28T14:20:02.000Z'),
      readyAt: new Date('2026-12-28T14:20:03.000Z'),
      changedTasks: 2,
      result: {
        total: 4,
        pending: 1,
        inProgress: 1,
        completed: 2,
        averageMs: 6 * HOUR_MS,
        slowest: [
          { id: taskId(1), title: 'Cerrar el mes', resolutionMs: 8 * HOUR_MS },
          { id: taskId(2), title: 'Comprar pan', resolutionMs: 4 * HOUR_MS },
        ],
      },
    });
  });

  test('BR-08 without completed tasks has no average', async () => {
    serveReports(readyReport(1, { changes: noneCompleted }));

    await expect(fetchLatestReport(signal)).resolves.toMatchObject({ result: { averageMs: undefined, slowest: [] } });
  });

  test('BR-08 an average of less than a second is still an average', async () => {
    serveReports(readyReport(1, { changes: { averageResolutionSeconds: 0 } }));

    await expect(fetchLatestReport(signal)).resolves.toMatchObject({ result: { averageMs: 0 } });
  });
});

describe('FR-15 the last report when it failed', () => {
  test('FR-15 failed says when and why', async () => {
    serveReports(failedReport('COPY_INCOMPLETE'));

    await expect(fetchLatestReport(signal)).resolves.toEqual({
      ...base,
      status: 'failed',
      failedAt: new Date('2026-12-28T14:20:30.000Z'),
      failureCode: 'COPY_INCOMPLETE',
    });
  });
});

describe('FR-18 the last report if it breaks the contract', () => {
  test.each([
    ['one ready without its result', { ...readyReport(), result: undefined }],
    ['a status that does not exist', { ...inProgressReport(), status: 'archived' }],
    ['a reason that does not exist', failedReport('TOO_TIRED')],
    ['a date that is not one', { ...inProgressReport(), expiresAt: 'soon' }],
  ])('is rejected if the API answers with %s', async (_case, report) => {
    api.use(http.get(REPORTS, () => HttpResponse.json({ items: [report] })));

    await expect(fetchLatestReport(signal)).rejects.toThrow('unexpected-response');
  });
});

test('FR-13 a report is requested with the time zone of the person, as the contract says', async () => {
  const { timeZones } = serveReports();

  await expect(requestReport('America/Lima')).resolves.toMatchObject({ id: reportId(9), status: 'in_progress' });

  expect(timeZones).toEqual(['America/Lima']);
  expect(schemaOf('ReportRequestInput').safeParse({ timeZone: timeZones[0] }).error).toBeUndefined();
});

test('FR-17 the CSV is asked for with the permission in a header, never in the address', async () => {
  let received: Request | undefined;
  api.use(
    http.get(REPORT_FILE, ({ request }) => {
      received = request;
      return reportCsv();
    }),
  );

  const file = await fetchReportCsv(reportId(1));

  expect(file?.name).toBe('reporte-2026-12-28.csv');
  expect(received?.url).toMatch(new RegExp(`${REPORTS}/${reportId(1)}/file\\?format=csv$`));
  expect(received?.headers.get('authorization')).toBe('Bearer access-token');
});
