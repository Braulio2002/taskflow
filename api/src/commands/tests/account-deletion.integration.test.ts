import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Person } from '../../../tests/support/person.ts';
import { TestApp } from '../../../tests/support/test-app.ts';
import { UuidV7Generator } from '../../core/ids/uuid-v7-generator.ts';
import { createAccountDeletion } from '../../features/accounts/index.ts';
import { countTasksOf } from '../../features/tasks/index.ts';
import { deleteOnRequest } from '../account-deletion-dialog.ts';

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

describe('account deletion on request', () => {
  it('finds the account by its address, counts its tasks and deletes it', async () => {
    const person = await Person.signUp(app.server);
    await person.createTask('Renovar el certificado');
    await person.createTask('Probar el respaldo');
    const { database, clock } = app;
    const { rows } = await sql<{ email: string }>`SELECT email FROM users WHERE id = ${person.id}`.execute(database);
    const email = rows[0]?.email ?? '';
    const said: string[] = [];
    const accounts = createAccountDeletion({
      database,
      clock,
      ids: new UuidV7Generator(clock),
      securityLog: { record: () => undefined },
      journalPath: join(folder, 'accounts.log'),
    });

    const isDeleted = await deleteOnRequest({
      ask: () => Promise.resolve(email),
      say: (text) => {
        said.push(text);
      },
      accounts,
      countTasks: (ownerId) => countTasksOf(database, ownerId),
    });

    expect(isDeleted).toBe(true);
    expect(said[0]).toContain('con 2 tareas');
    await expect(accounts.findAccount(email as never)).resolves.toBeUndefined();
  });
});
