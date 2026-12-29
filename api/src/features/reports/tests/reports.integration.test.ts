import { execFile } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { Person, type ReportView } from '../../../../tests/support/person.ts';
import { REPORTS_PER_HOUR, TestApp } from '../../../../tests/support/test-app.ts';
import { createDatabase } from '../../../core/database/database.ts';
import { UuidV7Generator } from '../../../core/ids/uuid-v7-generator.ts';
import type { MessageHandler } from '../../../core/messaging/rabbitmq-consumer.ts';
import { createWorkerMessagesHandler } from '../index.ts';

const CSV = 'Tarea,Estado\r\n"Llamar","Pendiente"\r\n';

let app: TestApp;
let person: Person;
let reportsDirectory: string;
let worker: MessageHandler;
beforeAll(async () => {
  reportsDirectory = await mkdtemp(join(tmpdir(), 'taskflow-reports-'));
  app = await TestApp.start({ reportsDirectory });
  const { database, clock, logs } = app;
  worker = createWorkerMessagesHandler({ database, clock, ids: new UuidV7Generator(clock), logger: logs.logger });
});
beforeEach(async () => {
  person = await Person.signUp(app.server);
});
afterAll(async () => {
  await app.stop();
  await rm(reportsDirectory, { recursive: true });
});

const SLOW_TASK = { taskId: '01980f4e-5c00-7a10-8000-00000000000a', title: 'Llamar', resolutionSeconds: 90 };

/** Lo que contesta el worker, sin pasar por RabbitMQ. */
async function answer(reportId: string, changes: object = {}, dataChanges: object = {}): Promise<void> {
  const { rows } = await sql<{ sequence: string }>`SELECT sequence FROM reports WHERE id = ${reportId}`.execute(
    app.database,
  );
  const message = {
    id: crypto.randomUUID(),
    type: 'report.generated',
    schema: 1,
    ownerId: person.id,
    correlationId: crypto.randomUUID(),
    data: {
      reportId,
      requestSequence: Number(rows[0]?.sequence),
      calculatedAt: app.now.toISOString(),
      counts: { pending: 2, inProgress: 1, completed: 1 },
      averageResolutionSeconds: 90,
      slowest: [SLOW_TASK],
      ...dataChanges,
    },
    ...changes,
  };
  await worker.handle(JSON.stringify(message));
}

async function readyReport(timeZone?: string): Promise<ReportView> {
  const { id } = await person.requestReport(timeZone);
  await answer(id);
  return person.getReport(id);
}

describe('POST /reports', () => {
  it('FR-13 BR-07 answers at once with a report in progress, always the same one', async () => {
    const response = await person.send('POST', '/reports', { payload: { timeZone: 'America/Lima' } });
    const report = response.json<ReportView>();
    expect(response.statusCode).toBe(202);
    expect(response.headers.location).toBe(`/api/v1/reports/${report.id}`);
    expect(report).toEqual({
      id: expect.any(String) as string,
      status: 'in_progress',
      requestedAt: app.now.toISOString(),
      expiresAt: new Date(app.now.getTime() + 30_000).toISOString(),
      correlationId: response.headers['x-correlation-id'],
    });
    expect(await person.requestReport()).toEqual(report);
    expect(await person.getReport(report.id)).toEqual(report);
  });

  it('BR-07 many clicks at the same time start a single report', async () => {
    const reports = await Promise.all(Array.from({ length: 5 }, async () => person.requestReport()));
    expect(new Set(reports.map(({ id }) => id)).size).toBe(1);
  });

  it.each([
    [{}, 'INVALID_TYPE'],
    [{ timeZone: 'America/Macondo' }, 'TIME_ZONE_UNKNOWN'],
  ])('FR-18 rejects %j', async (payload, code) => {
    const response = await person.send('POST', '/reports', { payload });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ errors: [{ field: 'timeZone', code }] });
  });

  it('limits the reports of each person, and says how long to wait', async () => {
    for (let count = 0; count < REPORTS_PER_HOUR; count += 1) await readyReport();
    const rejected = await person.send('POST', '/reports', { payload: { timeZone: 'UTC' } });
    expect([rejected.statusCode, rejected.json(), rejected.headers['retry-after']]).toMatchObject([
      429,
      { code: 'TOO_MANY_REPORTS' },
      '3600',
    ]);
    const other = await Person.signUp(app.server);
    expect((await other.requestReport()).status).toBe('in_progress');
  });
});

describe('GET /reports', () => {
  it('FR-14 shows the result of a report', async () => {
    const report = await readyReport();
    expect(report).toEqual({
      id: report.id,
      status: 'ready',
      requestedAt: app.now.toISOString(),
      calculatedAt: app.now.toISOString(),
      readyAt: app.now.toISOString(),
      correlationId: report.correlationId,
      changedTasks: 0,
      result: {
        total: 4,
        pending: 2,
        inProgress: 1,
        completed: 1,
        averageResolutionSeconds: 90,
        slowest: [SLOW_TASK],
      },
    });
  });

  it('FR-16 counts the tasks that changed after the report, each one once', async () => {
    const before = await person.createTask('Antes');
    const { id } = await readyReport();
    const { id: added } = await person.createTask('Después');
    await person.moveTask(added, 'in_progress', 'completed');
    await person.send('DELETE', `/tasks/${before.id}`);
    expect(await person.getReport(id)).toMatchObject({ changedTasks: 2 });
  });

  it('FR-15 shows as failed a report that nobody answered in thirty seconds, and accepts it late', async () => {
    const { id } = await person.requestReport();
    app.advance(29_999);
    expect(await person.getReport(id)).toMatchObject({ status: 'in_progress' });
    app.advance(1);
    expect(await person.getReport(id)).toMatchObject({
      status: 'failed',
      failureCode: 'REPORT_TIMED_OUT',
      failedAt: app.now.toISOString(),
    });
    await answer(id);
    expect(await person.getReport(id)).toMatchObject({ status: 'ready' });
  });
});

describe('the list of GET /reports', () => {
  it('lists the latest ones first, and only as many as it was asked for', async () => {
    const empty = await person.send('GET', '/reports');
    expect(empty.json()).toEqual({ items: [] });
    const first = await readyReport();
    app.advance(1000);
    const second = await person.requestReport();
    const idsFor = async (query: string): Promise<string[]> => {
      const { items } = (await person.send('GET', `/reports${query}`)).json<{ items: ReportView[] }>();
      return items.map(({ id }) => id);
    };
    expect(await idsFor('')).toEqual([second.id]);
    expect(await idsFor('?limit=20')).toEqual([second.id, first.id]);
    expect((await person.send('GET', '/reports?limit=21')).statusCode).toBe(422);
  });
});

describe('what the worker answers', () => {
  it.each([
    ['is not JSON', 'x', 'it is not JSON'],
    ['is not a message', '[]', ': invalid_type'],
  ])('sets aside a message that %s', async (_case, body, problem) => {
    await expect(worker.handle(body)).rejects.toMatchObject({ problems: [problem] });
  });

  it.each([
    ['of a type that does not exist', { type: 'report.sent' }, {}, 'type: invalid_union'],
    ['with a shape of the future', { schema: 2 }, {}, 'schema: invalid_value'],
    [
      'with a negative count',
      {},
      { counts: { pending: -1, inProgress: 0, completed: 0 } },
      'data.counts.pending: too_small',
    ],
    ['with half a second', {}, { averageResolutionSeconds: 0.5 }, 'data.averageResolutionSeconds: invalid_type'],
    ['with too many tasks', {}, { slowest: Array.from({ length: 21 }, () => SLOW_TASK) }, 'data.slowest: too_big'],
    [
      'with an impossible time',
      {},
      { averageResolutionSeconds: 1_000_000_001 },
      'data.averageResolutionSeconds: too_big',
    ],
    [
      'with a title too long',
      {},
      { slowest: [{ ...SLOW_TASK, title: 'a'.repeat(201) }] },
      'data.slowest.0.title: custom',
    ],
  ])('sets aside a result %s, and says which field is wrong', async (_case, changes, dataChanges, problem) => {
    const { id } = await person.requestReport();
    await expect(answer(id, changes, dataChanges)).rejects.toMatchObject({ problems: [problem] });
    expect(await person.getReport(id)).toMatchObject({ status: 'in_progress' });
  });
});

describe('what the worker answers and cannot be saved', () => {
  it('waits when the database does not answer, instead of blaming the message', async () => {
    const { clock, logs } = app;
    const database = createDatabase({ ...inject('database'), port: 1 }, logs.logger);
    const ids = new UuidV7Generator(clock);
    const withoutDatabase = createWorkerMessagesHandler({ database, clock, ids, logger: logs.logger });
    const { id: reportId } = await person.requestReport();
    const message = { id: crypto.randomUUID(), type: 'report.failed', schema: 1, ownerId: person.id };
    const data = { reportId, requestSequence: 1, code: 'GENERATION_FAILED' };
    const body = JSON.stringify({ ...message, correlationId: crypto.randomUUID(), data });
    await expect(withoutDatabase.handle(body)).rejects.toSatisfy((error) => withoutDatabase.isUnavailable(error));
    await expect(withoutDatabase.checkAvailable()).rejects.toThrow();
    await expect(worker.checkAvailable()).resolves.toBeUndefined();
    await database.destroy();
  });

  it('FR-11 an answer in the name of another person does not touch the report', async () => {
    const { id } = await person.requestReport();
    const other = await Person.signUp(app.server);
    await answer(id, { ownerId: other.id });
    expect(await person.getReport(id)).toMatchObject({ status: 'in_progress' });
  });
});

describe('GET /reports/{id}/file', () => {
  const download = async (id: string, format = 'csv') => person.send('GET', `/reports/${id}/file?format=${format}`);

  it('FR-17 downloads the file, with the date of the person who asked for it in its name', async () => {
    const { id } = await readyReport('Pacific/Kiritimati');
    await writeFile(join(reportsDirectory, `${id}.csv`), `\uFEFF${CSV}`);
    await writeFile(join(reportsDirectory, `${id}.json`), '{"tasks":[]}');

    const csv = await download(id);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toBe(`\uFEFF${CSV}`);
    expect(csv.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="reporte-2026-12-29.csv"',
      'content-length': String(Buffer.byteLength(`\uFEFF${CSV}`)),
      'cache-control': 'no-store',
    });
    const json = await download(id, 'json');
    expect(json.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(json.json()).toEqual({ tasks: [] });
  });

  it('FR-17 says why there is nothing to download', async () => {
    const { id } = await person.requestReport();
    const notReady = await download(id);
    expect([notReady.statusCode, notReady.json()]).toMatchObject([409, { code: 'REPORT_NOT_READY' }]);
    await answer(id);
    const gone = await download(id);
    expect([gone.statusCode, gone.json()]).toMatchObject([410, { code: 'REPORT_FILE_GONE' }]);
    expect((await download(id, 'pdf')).statusCode).toBe(422);
  });

  // Windows solo deja crear enlaces a quien administra la máquina. En CI y en el contenedor, que son Linux, sí corre.
  it.skipIf(process.platform === 'win32')('NFR-08 never follows a link to another file', async () => {
    const { id } = await readyReport();
    const secret = join(reportsDirectory, 'secret');
    await writeFile(secret, 'a secret');
    await symlink(secret, join(reportsDirectory, `${id}.csv`));
    const response = await download(id);
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('a secret');
  });

  it.skipIf(process.platform === 'win32')('NFR-08 a pipe in the place of a file does not hold the API', async () => {
    const { id } = await readyReport();
    await promisify(execFile)('mkfifo', [join(reportsDirectory, `${id}.csv`)]);
    expect((await download(id)).statusCode).toBe(500);
  });
});
