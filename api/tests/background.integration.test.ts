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

function backgroundOf({ database, logs, clock }: TestApp): BackgroundWork {
  const rabbitMq = inject('rabbitMq').api;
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
    expect(app.logs.lines.filter((line) => line.correlationId === correlationId)).toContainEqual(
      expect.objectContaining({ message: 'worker answer received', type: 'report.generated', isUseful: true }),
    );
  });
});

describe('the API when the worker misses a change', () => {
  startTheWork();

  it('BR-06 when the worker misses a change, it receives every task and the request again', async () => {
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

  it('BR-06 many tasks go in parts of 500, in a fixed order', async () => {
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
