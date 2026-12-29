import { sql } from 'kysely';
import { Client } from 'pg';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';
import { NetworkLink } from '../../../tests/support/network-link.ts';
import { TestApp } from '../../../tests/support/test-app.ts';
import type { Database } from '../database/database.ts';
import { isDatabaseUnavailable } from '../database/database-errors.ts';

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
