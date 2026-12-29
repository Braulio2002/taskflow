import { sql } from 'kysely';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { NetworkLink } from '../../../tests/support/network-link.ts';
import { TestApp } from '../../../tests/support/test-app.ts';
import type { Database } from '../database/database.ts';
import { isDatabaseUnavailable } from '../database/database-errors.ts';
import { BATCH_SIZE, deleteInBatches } from '../database/delete-in-batches.ts';

/** Un puerto que nadie usa: la conexión se rechaza al instante, igual que con PostgreSQL detenido. */
const CLOSED_PORT = 1;
const QUERY_TIMEOUT_MS = 7000;

async function processIdOf(database: Database): Promise<number | undefined> {
  const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(database);
  return rows[0]?.pid;
}

/** Lo que pasa con cada conexión cuando PostgreSQL se reinicia. */
async function closeFromTheServer(processId: number | undefined): Promise<void> {
  const { name, ...connection } = inject('database');
  const other = new Client({ ...connection, database: name });
  await other.connect();
  await other.query('SELECT pg_terminate_backend($1)', [processId]);
  await other.end();
}

let app: TestApp;

describe('deleteInBatches', () => {
  beforeEach(async () => {
    app = await TestApp.start();
  });
  afterEach(async () => {
    await app.stop();
  });

  /** Tantos intentos de ingreso viejos como se pida, que esta prueba reconoce por su cuenta de fallos. */
  async function addAttempts(count: number, mark: number): Promise<void> {
    await sql`
      INSERT INTO sign_in_attempts (attempt_key, failures, window_started_at)
      SELECT sha256((${crypto.randomUUID()}::text || n)::bytea), ${mark}, ${app.now} FROM generate_series(1, ${count}) n`.execute(
      app.database,
    );
  }

  const deleteMarked = (mark: number) => (batchSize: number) => sql`
    DELETE FROM sign_in_attempts
    WHERE attempt_key IN (SELECT attempt_key FROM sign_in_attempts WHERE failures = ${mark} LIMIT ${batchSize})`;

  it('goes on until nothing is left, and says how many there were', async () => {
    const mark = 1_000_001;
    await addAttempts(2 * BATCH_SIZE + 7, mark);
    const cleanup = { database: app.database, stopping: new AbortController().signal };
    expect(await deleteInBatches(cleanup, deleteMarked(mark))).toBe(2 * BATCH_SIZE + 7);
    expect(await deleteInBatches(cleanup, deleteMarked(mark))).toBe(0);
  });

  it('stops after the batch in hand when it is asked to stop', async () => {
    const mark = 1_000_002;
    await addAttempts(BATCH_SIZE + 1, mark);
    const cleanup = { database: app.database, stopping: AbortSignal.abort() };
    expect(await deleteInBatches(cleanup, deleteMarked(mark))).toBe(BATCH_SIZE);
  });
});

function stopTheAppAfterEach(): void {
  afterEach(async () => {
    vi.useRealTimers();
    await app.stop();
  });
}

describe('when PostgreSQL is not available', () => {
  stopTheAppAfterEach();

  it('the process is alive but not ready, and says when to try again', async () => {
    app = await TestApp.start({ databaseAddress: { host: 'localhost', port: CLOSED_PORT } });
    expect((await app.server.inject('/health/live')).statusCode).toBe(200);

    const response = await app.server.inject('/health/ready');
    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('5');
    expect(response.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });
});

describe('when PostgreSQL drops a connection', () => {
  stopTheAppAfterEach();

  it('a connection that the server closes while idle does not stop the process', async () => {
    app = await TestApp.start();
    await closeFromTheServer(await processIdOf(app.database));

    await expect.poll(() => app.logs.text).toContain('idle database connection failed');
    expect(app.logs.lines.at(-1)).toMatchObject({ reason: 'terminating connection due to administrator command' });
    expect(app.logs.text).not.toContain('secretKey');
    expect((await app.server.inject('/health/ready')).statusCode).toBe(200);
  });

  it('a connection that the server closes in the middle of a transaction only fails that transaction', async () => {
    app = await TestApp.start();
    const interrupted = app.database.transaction().execute(async (transaction) => {
      const processId = await processIdOf(transaction);
      await closeFromTheServer(processId);
      await processIdOf(transaction);
    });

    await expect(interrupted).rejects.toSatisfy(isDatabaseUnavailable);
    expect((await app.server.inject('/health/ready')).statusCode).toBe(200);
  });

  it('a connection that stops answering is replaced instead of being used again', async () => {
    const link = await NetworkLink.open(inject('database'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    app = await TestApp.start({ databaseAddress: { host: link.host, port: link.port } });
    expect((await app.server.inject('/health/ready')).statusCode).toBe(200);

    const queryArrived = link.silence();
    const [unanswered] = await Promise.all([
      app.server.inject('/health/ready'),
      queryArrived.then(async () => vi.advanceTimersByTimeAsync(QUERY_TIMEOUT_MS)),
    ]);
    expect(unanswered.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

    expect((await app.server.inject('/health/ready')).statusCode).toBe(200);
    link.close();
  });
});
