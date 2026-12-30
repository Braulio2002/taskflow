import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createBackgroundWork, type BackgroundWork } from '../src/background.ts';
import { contractProblems } from './support/event-contract.ts';
import { MESSAGING_TURN_TIMEOUT_MS, takeMessagingTurn } from './support/messaging-turn.ts';
import { Person } from './support/person.ts';
import type { ReceivedMessage } from './support/queue-reader.ts';
import { TestApp } from './support/test-app.ts';
import { WorkerDouble } from './support/worker-double.ts';

const WAIT = { timeout: 10_000, interval: 25 };

const RESULT = {
  calculatedAt: '2026-12-28T14:00:01.000Z',
  counts: { pending: 1, inProgress: 0, completed: 0 },
  averageResolutionSeconds: null,
  slowest: [],
};

let app: TestApp;
let person: Person;

function backgroundOf({ database, logs, clock }: TestApp, rabbitMqPort?: number): BackgroundWork {
  const { api } = inject('rabbitMq');
  const rabbitMq = { ...api, port: rabbitMqPort ?? api.port };
  return createBackgroundWork({ config: { rabbitMq }, database, logger: logs.logger, clock });
}

beforeAll(takeMessagingTurn, MESSAGING_TURN_TIMEOUT_MS);
beforeAll(async () => {
  app = await TestApp.start();
});
beforeEach(async () => {
  person = await Person.signUp(app.server);
});
afterAll(async () => {
  await app.stop();
});

let work: BackgroundWork;
let worker: WorkerDouble;
async function receive(count: number): Promise<ReceivedMessage['body'][]> {
  await expect.poll(() => worker.receivedFrom(person.id).length, WAIT).toBe(count);
  return worker.receivedFrom(person.id);
}

const statusOf = async (id: string): Promise<string> => (await person.getReport(id)).status;

function startTheWork(): void {
  beforeAll(async () => {
    work = backgroundOf(app);
    work.start();
    worker = await WorkerDouble.start();
  });
  afterAll(async () => {
    await work.stop();
    await worker.stop();
  });
}

describe('the API and the worker', () => {
  startTheWork();

  it('FR-13 FR-14 a report goes to the worker and comes back ready, with the same tracking code', async () => {
    await person.createTask('Llamar');
    const { id: reportId, correlationId } = await person.requestReport();
    const [, request] = await receive(2);
    if (request === undefined) throw new Error('The request did not arrive');
    expect((await contractProblems('api-to-worker'))(request)).toBeNull();
    expect(request).toMatchObject({ type: 'report.requested', sequence: 2, correlationId, data: { reportId } });

    const data = { reportId, requestSequence: request.sequence, ...RESULT };
    const answer = await worker.answer({ ownerId: person.id, type: 'report.generated', data, to: request });
    expect((await contractProblems('worker-to-api'))(answer)).toBeNull();
    await expect.poll(async () => statusOf(reportId), WAIT).toBe('ready');
    // El registro sale un instante después de guardar el resultado.
    const written = () => app.logs.lines.filter((line) => line.correlationId === correlationId);
    await expect
      .poll(written, WAIT)
      .toContainEqual(
        expect.objectContaining({ message: 'worker answer received', type: 'report.generated', isUseful: true }),
      );
  });
});

describe('the API when the worker misses a change', () => {
  startTheWork();

  it('FR-12 when the worker misses a change, it receives every task and the request again', async () => {
    const task = await person.createTask('Llamar', { description: 'No sale de la API' });
    const { id: reportId, correlationId } = await person.requestReport();
    const request = (await receive(2))[1];
    if (request === undefined) throw new Error('The request did not arrive');
    const data = { reportId, requestSequence: request.sequence };
    const notice = await worker.answer({ ownerId: person.id, type: 'snapshot.requested', data, to: request });
    expect((await contractProblems('worker-to-api'))(notice)).toBeNull();

    const [, , snapshot, repeated] = await receive(4);
    const problemsOf = await contractProblems('api-to-worker');
    const { id: causationId } = notice as { id: string };
    expect([snapshot, repeated].map((message) => message && problemsOf(message))).toEqual([null, null]);
    expect(snapshot).toMatchObject({ type: 'snapshot.sent', sequence: 3, correlationId, causationId });
    expect(snapshot).toMatchObject({ data: { part: 1, parts: 1, tasks: [{ id: task.id, title: 'Llamar' }] } });
    expect(repeated).toMatchObject({ type: 'report.requested', sequence: 4, correlationId, causationId });
    expect(JSON.stringify(snapshot)).not.toContain('No sale de la API');
  });

  it('many tasks go in parts of 500, in a fixed order', async () => {
    await sql`
      INSERT INTO tasks (id, user_id, title, title_search, status, created_at, updated_at)
      SELECT uuidv7(), ${person.id}, 'Tarea ' || n, 'tarea ' || n, 'pending', now(), now()
      FROM generate_series(1, 501) n`.execute(app.database);
    const { id: reportId } = await person.requestReport();
    const [request] = await receive(1);
    if (request === undefined) throw new Error('The request did not arrive');
    const data = { reportId, requestSequence: request.sequence };
    await worker.answer({ ownerId: person.id, type: 'snapshot.requested', data, to: request });

    const parts = (await receive(4)).slice(1, 3) as unknown as { data: { part: number; tasks: { id: string }[] } }[];
    expect(parts.map(({ data: { part, tasks } }) => [part, tasks.length])).toEqual([
      [1, 500],
      [2, 1],
    ]);
    const ids = parts.flatMap(({ data: { tasks } }) => tasks.map(({ id }) => id));
    expect(new Set(ids).size).toBe(501);
    expect(ids).toEqual(ids.toSorted((one, other) => one.localeCompare(other, 'en')));
  });
});

describe('the API with the other answers of the worker', () => {
  startTheWork();

  it('FR-15 shows a failure that the worker reports', async () => {
    const { id: reportId } = await person.requestReport();
    const [request] = await receive(1);
    if (request === undefined) throw new Error('The request did not arrive');
    const data = { reportId, requestSequence: request.sequence, code: 'GENERATION_FAILED' };
    const answer = await worker.answer({ ownerId: person.id, type: 'report.failed', data, to: request });
    expect((await contractProblems('worker-to-api'))(answer)).toBeNull();
    await expect.poll(async () => statusOf(reportId), WAIT).toBe('failed');
    expect(await person.getReport(reportId)).toMatchObject({ failureCode: 'GENERATION_FAILED' });
  });

  it('forgets an answer for an account that no longer exists, instead of trying forever', async () => {
    const { id: reportId } = await person.requestReport();
    const [request] = await receive(1);
    if (request === undefined) throw new Error('The request did not arrive');
    const data = { reportId, requestSequence: request.sequence, ...RESULT };
    await worker.answer({ ownerId: crypto.randomUUID(), type: 'report.generated', data, to: request });
    await expect.poll(() => app.logs.text, WAIT).toContain('the account no longer exists');
    expect(await statusOf(reportId)).toBe('in_progress');
  });
});

async function countOf(table: string): Promise<number> {
  const { rows } = await sql<{ total: string }>`
      SELECT count(*) AS total FROM ${sql.table(table)} WHERE user_id = ${person.id}`.execute(app.database);
  return Number(rows[0]?.total);
}

const counts = async (): Promise<number[]> =>
  Promise.all(['reports', 'outbox_events', 'sessions', 'idempotency_keys'].map(countOf));

/** Una cuenta con algo en cada tabla, que se guardó hace tantos días. */
async function agedAccount(days: { long: number; week: number; day: number }): Promise<Person> {
  person = await Person.signUp(app.server);
  const headers = { 'idempotency-key': crypto.randomUUID() };
  await person.send('POST', '/tasks', { payload: { title: 'Llamar' }, headers });
  await person.requestReport();
  const ago = (count: number): Date => new Date(app.now.getTime() - count * 86_400_000);
  const { id } = person;
  // El pedido del reporte sigue esperando su envío: ese evento no se borra nunca.
  await sql`UPDATE outbox_events SET occurred_at = ${ago(days.long)} WHERE user_id = ${id}`.execute(app.database);
  await sql`UPDATE outbox_events SET published_at = ${ago(days.long)}, payload = NULL
      WHERE user_id = ${id} AND event_type = 'task.created'`.execute(app.database);
  await sql`UPDATE reports SET requested_at = ${ago(days.long)} WHERE user_id = ${id}`.execute(app.database);
  await sql`UPDATE sessions SET created_at = ${ago(90)}, revoked_at = ${ago(days.week)}
      WHERE user_id = ${id}`.execute(app.database);
  await sql`UPDATE idempotency_keys SET created_at = ${ago(days.day)} WHERE user_id = ${id}`.execute(app.database);
  return person;
}

describe('the daily cleanup', () => {
  it('deletes what is too old when the API starts, and nothing else', async () => {
    const recent = await agedAccount({ long: 29, week: 6, day: 0.9 });
    const old = await agedAccount({ long: 31, week: 8, day: 1.1 });
    const [recentKey, oldKey] = [
      crypto.getRandomValues(new Uint8Array(32)),
      crypto.getRandomValues(new Uint8Array(32)),
    ];
    for (const [key, days] of [
      [recentKey, 0.9],
      [oldKey, 1.1],
    ] as const) {
      const startedAt = new Date(app.now.getTime() - days * 86_400_000);
      await sql`INSERT INTO sign_in_attempts VALUES (${Buffer.from(key)}, 1, ${startedAt})`.execute(app.database);
    }
    // Sin RabbitMQ no se publica nada: así se ve que un evento que todavía espera no se borra.
    const background = backgroundOf(app, 1);
    background.start();
    await expect.poll(async () => (await counts())[3], WAIT).toBe(0);
    await background.stop();

    expect(await counts()).toEqual([0, 1, 0, 0]);
    person = recent;
    expect(await counts()).toEqual([1, 2, 1, 1]);
    expect((await old.send('GET', '/tasks/summary')).json()).toMatchObject({ pending: 1 });
    const { rows } = await sql<{ attempt_key: Buffer }>`
      SELECT attempt_key FROM sign_in_attempts WHERE attempt_key IN (${Buffer.from(recentKey)}, ${Buffer.from(oldKey)})`.execute(
      app.database,
    );
    expect(rows).toEqual([{ attempt_key: Buffer.from(recentKey) }]);
  });
});
