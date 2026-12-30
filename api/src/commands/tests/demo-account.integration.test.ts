import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MASTER_KEY, PUBLIC_ORIGIN, TASKS_PER_PERSON, TestApp } from '../../../tests/support/test-app.ts';
import { createDemoAccount } from '../demo-account.ts';

const NOW = new Date('2027-03-02T13:00:00.000Z');
const EMAIL = 'marisol.demo-test@example.com';
const PASSWORD = 'una clave de prueba larga';

let app: TestApp;
let userId: string;
beforeAll(async () => {
  app = await TestApp.start();
  const { database } = app;
  await createDemoAccount({
    database,
    securityLog: { record: () => undefined },
    masterKey: MASTER_KEY,
    tasksPerPerson: TASKS_PER_PERSON,
    now: NOW,
    email: EMAIL,
    password: PASSWORD,
  });
  const { rows } = await sql<{ id: string }>`SELECT id FROM users WHERE email = ${EMAIL}`.execute(database);
  userId = rows[0]?.id ?? '';
});
afterAll(async () => {
  await app.stop();
});

/** El «ahora» del diseño es el 28/12 a las 16:42 de Perú. */
const ago = (designTime: string): Date =>
  new Date(NOW.getTime() - (Date.parse('2026-12-28T16:42:00-05:00') - Date.parse(`${designTime}:00-05:00`)));

describe('demo account', () => {
  it('has the 24 tasks of the design in their states', async () => {
    const { rows } = await sql`
      SELECT status, count(*)::int AS tasks FROM tasks WHERE user_id = ${userId} GROUP BY status ORDER BY status
    `.execute(app.database);

    expect(rows).toEqual([
      { status: 'completed', tasks: 11 },
      { status: 'in_progress', tasks: 4 },
      { status: 'pending', tasks: 9 },
    ]);
  });

  it('dates each task as far from the run as the design dates it from its own now', async () => {
    const { rows } = await sql`
      SELECT created_at, started_at, completed_at FROM tasks
      WHERE user_id = ${userId} AND title = 'Avisar cuando falla una factura'
    `.execute(app.database);

    expect(rows).toEqual([
      {
        created_at: ago('2026-12-24T08:40'),
        started_at: ago('2026-12-24T09:00'),
        completed_at: ago('2026-12-28T10:20'),
      },
    ]);
  });

  it('leaves one event per change, numbered in the order they happened', async () => {
    const { rows } = await sql<{ sequence: number; occurred_at: Date }>`
      SELECT sequence::int AS sequence, occurred_at FROM outbox_events WHERE user_id = ${userId} ORDER BY sequence
    `.execute(app.database);

    // 24 creaciones, 15 inicios (4 en curso y 11 completadas) y 11 finales.
    expect(rows.map((row) => row.sequence)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
    const times = rows.map((row) => row.occurred_at.getTime());
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });
});

describe('creating the demo account', () => {
  it('creates nothing when a person cannot have that many tasks', async () => {
    const email = 'marisol.over-the-limit@example.com';

    const creation = createDemoAccount({
      database: app.database,
      securityLog: { record: () => undefined },
      masterKey: MASTER_KEY,
      tasksPerPerson: 23,
      now: NOW,
      email,
      password: PASSWORD,
    });

    await expect(creation).rejects.toThrow('Nothing was created');
    const { rows } = await sql`SELECT id FROM users WHERE email = ${email}`.execute(app.database);
    expect(rows).toEqual([]);
  });

  it('can sign in with the password it was given', async () => {
    const response = await app.server.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { origin: PUBLIC_ORIGIN },
      payload: { email: EMAIL, password: PASSWORD },
    });

    expect(response.statusCode).toBe(201);
  });
});
