import { once } from 'node:events';
import type { Socket } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { LogRecorder } from '../../../../tests/support/log-recorder.ts';
import { createHttpServer } from '../../../core/http/http-server.ts';
import { registerPrivateArea } from '../../../core/http/private-area.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { GetReport } from '../application/get-report.use-case.ts';
import { ListReports } from '../application/list-reports.use-case.ts';
import { OpenReportFile } from '../application/open-report-file.use-case.ts';
import type { ReportFiles, ReportReader } from '../application/reports.ports.ts';
import { RequestReport } from '../application/request-report.use-case.ts';
import { reportsRoutes } from '../presentation/reports.routes.ts';
import { InMemoryReports } from './support/in-memory-reports.ts';
import { ReportsHarness } from './support/reports-harness.ts';

const REPORT_ID = '01980f4e-5c00-7a10-8000-00000000000b';

/** Las rutas de verdad, en un puerto de verdad: solo así una persona se puede ir a mitad de una petición. */
async function startServer(files: ReportFiles) {
  const harness = new ReportsHarness();
  const { id } = await harness.request();
  await harness.answer(harness.stored(id));
  const reader: ReportReader = {
    find: async () => Promise.resolve(harness.stored(id)),
    latest: async () => Promise.resolve([]),
    countChangedTasks: async () => Promise.resolve(0),
  };
  const clock = { now: () => harness.now };
  const unitOfWork = new InMemoryReports();
  const server = await createHttpServer({ logger: new LogRecorder().logger, featureProblems: {} });
  const authenticate = async () => Promise.resolve('owner' as UserId);
  await registerPrivateArea(server, { authenticate, requestsPerMinute: 60 }, async (area) => {
    await area.register(reportsRoutes, {
      requestReport: new RequestReport({ unitOfWork, clock, ids: { next: () => REPORT_ID }, reportsPerHour: 1 }),
      listReports: new ListReports({ reader, clock }),
      getReport: new GetReport({ reader, clock }),
      openReportFile: new OpenReportFile({ reader, files }),
    });
  });
  return server;
}

describe('downloading a report', () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  afterEach(async () => {
    await server.close();
  });

  it('FR-17 closes the file when the person leaves before receiving anything', async () => {
    const leaving = new AbortController();
    const content = Readable.from([Buffer.from('Tarea')]);
    const { promise: connected, resolve: connect } = Promise.withResolvers<Socket>();
    server = await startServer({
      open: async () => {
        const socket = await connected;
        leaving.abort();
        await once(socket, 'close');
        return { size: 5, content };
      },
    });
    server.server.once('connection', connect);
    const address = await server.listen({ port: 0, host: '127.0.0.1' });

    const download = fetch(`${address}/reports/${REPORT_ID}/file?format=csv`, { signal: leaving.signal });
    await expect(download).rejects.toThrow('abort');
    await expect.poll(() => content.destroyed).toBe(true);
  });
});
