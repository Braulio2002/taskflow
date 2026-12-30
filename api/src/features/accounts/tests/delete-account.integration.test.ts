import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contractProblems } from '../../../../tests/support/event-contract.ts';
import { Person } from '../../../../tests/support/person.ts';
import { TestApp } from '../../../../tests/support/test-app.ts';
import { UuidV7Generator } from '../../../core/ids/uuid-v7-generator.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { createAccountDeletion, type AccountDeletion } from '../index.ts';

let app: TestApp;
let folder: string;
beforeAll(async () => {
  app = await TestApp.start();
  folder = await mkdtemp(join(tmpdir(), 'taskflow-deletions-'));
});
afterAll(async () => {
  await app.stop();
  await rm(folder, { recursive: true });
});

function deletion(journalPath = join(folder, 'accounts.log')): AccountDeletion {
  const { database, clock } = app;
  const securityLog = { record: () => undefined };
  return createAccountDeletion({ database, clock, ids: new UuidV7Generator(clock), securityLog, journalPath });
}

const deleteAccount = (person: Person, journalPath?: string): Promise<boolean> =>
  deletion(journalPath).deleteAccount.execute(person.id as UserId);

/** Una cuenta con algo en cada tabla suya. */
async function personWithData(): Promise<Person> {
  const person = await Person.signUp(app.server);
  const task = await person.createTask('Renovar el certificado');
  await person.moveTask(task.id, 'in_progress');
  await person.send('POST', '/tasks', {
    payload: { title: 'Probar el respaldo' },
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  await person.requestReport();
  return person;
}

async function rowsOf(userId: string): Promise<Record<string, number>> {
  const { rows } = await sql<Record<string, number>>`
    SELECT (SELECT count(*) FROM users WHERE id = ${userId})::int AS users,
      (SELECT count(*) FROM sessions WHERE user_id = ${userId})::int AS sessions,
      (SELECT count(*) FROM tasks WHERE user_id = ${userId})::int AS tasks,
      (SELECT count(*) FROM idempotency_keys WHERE user_id = ${userId})::int AS keys,
      (SELECT count(*) FROM reports WHERE user_id = ${userId})::int AS reports,
      (SELECT count(*) FROM outbox_events WHERE user_id = ${userId})::int AS events
  `.execute(app.database);
  return rows[0] ?? {};
}

const EVERYTHING = { users: 1, sessions: 1, tasks: 2, keys: 1, reports: 1, events: 4 };
const ONLY_THE_NOTICE = { users: 0, sessions: 0, tasks: 0, keys: 0, reports: 0, events: 1 };

describe('account deletion', () => {
  it('removes everything the account had and leaves what other people have', async () => {
    const person = await personWithData();
    const neighbour = await personWithData();

    await expect(deleteAccount(person)).resolves.toBe(true);

    await expect(rowsOf(person.id)).resolves.toEqual(ONLY_THE_NOTICE);
    await expect(rowsOf(neighbour.id)).resolves.toEqual(EVERYTHING);
    await expect(readFile(join(folder, 'accounts.log'), 'utf8')).resolves.toContain(person.id);
  });

  it('leaves one event for the worker, with the next number of the person and no data', async () => {
    const person = await personWithData();

    await deleteAccount(person);

    const { rows } = await sql<object>`
      SELECT event_id AS id, event_type AS type, 1 AS schema, occurred_at AS "occurredAt", user_id AS "ownerId",
        sequence::int AS sequence, correlation_id AS "correlationId", causation_id AS "causationId", payload AS data
      FROM outbox_events WHERE user_id = ${person.id}`.execute(app.database);
    expect(rows).toEqual([expect.objectContaining({ type: 'account.deleted', sequence: 5, data: {} })]);
    const problemsOf = await contractProblems('api-to-worker');
    expect(problemsOf(JSON.parse(JSON.stringify(rows[0])) as object)).toBeNull();
  });

  it('rejects the token of a deleted account on its next change', async () => {
    const person = await personWithData();

    await deleteAccount(person);
    const response = await person.send('POST', '/tasks', { payload: { title: 'Otra' } });

    expect(response.statusCode).toBe(401);
  });
});

describe('account deletion that is repeated or fails', () => {
  it('can be repeated on an account that is already gone', async () => {
    const person = await personWithData();
    const journalPath = join(folder, 'repeat.log');
    await deleteAccount(person, journalPath);

    await expect(deletion(journalPath).deletedAccounts()).resolves.toEqual([person.id]);
    await expect(deleteAccount(person, journalPath)).resolves.toBe(false);
  });

  it('keeps the account when the deletion cannot be written down', async () => {
    const person = await personWithData();

    await expect(deleteAccount(person, folder)).rejects.toThrow('EISDIR');

    await expect(rowsOf(person.id)).resolves.toEqual(EVERYTHING);
  });
});
