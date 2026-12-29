import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Person, type Method, type TaskView } from './support/person.ts';
import { REQUESTS_PER_MINUTE, TestApp } from './support/test-app.ts';

/** Las únicas rutas que atienden sin un token. Cualquier otra que se agregue tiene que exigirlo. */
const PUBLIC_OPERATIONS = ['registerUser', 'signIn', 'renewSession', 'signOut'];

/** Un cuerpo válido para cada ruta que cambia una tarea: así, si responde 404, es por la dueña y no por los datos. */
const BODIES: Record<string, object | undefined> = {
  getTask: undefined,
  editTask: { version: 1, title: 'Ajena' },
  changeTaskStatus: { status: 'in_progress' },
  deleteTask: undefined,
};

interface Operation {
  readonly id: string;
  readonly method: Method;
  readonly path: string;
}

/** Salen del contrato, que se genera de las rutas: ninguna se queda fuera de estas pruebas por olvido. */
function operationsOf(app: TestApp): Operation[] {
  const { paths = {} } = app.server.swagger();
  return Object.entries(paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, { operationId: string }>).map(([method, { operationId }]) => ({
      id: operationId,
      method: method.toUpperCase() as Method,
      path: path.replace('/api/v1', ''),
    })),
  );
}

let app: TestApp;
let owner: Person;
let task: TaskView;
beforeAll(async () => {
  app = await TestApp.start();
  await app.server.ready();
  owner = await Person.signUp(app.server);
  task = await owner.createTask('Solo mía');
});
afterAll(async () => {
  await app.stop();
});

describe('every private route', () => {
  it.each([
    ['without a token', {}],
    ['with another way to identify oneself', { authorization: 'Basic bWFyaXNvbDpsdW5h' }],
    ['with a token that nobody signed', { authorization: 'Bearer a.b.c' }],
  ])('FR-11 answers 401 %s', async (_case, headers) => {
    const operations = operationsOf(app).filter(({ id }) => !PUBLIC_OPERATIONS.includes(id));
    expect(operations.length).toBeGreaterThan(0);
    for (const { method, path } of operations) {
      const response = await app.server.inject({ method, url: `/api/v1${path.replace('{id}', task.id)}`, headers });
      expect([method, path, response.statusCode]).toEqual([method, path, 401]);
      expect(response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(response.headers['www-authenticate']).toBe('Bearer');
    }
  });

  it('FR-11 answers 404 for the task of another person, exactly as if it did not exist', async () => {
    const stranger = await Person.signUp(app.server);
    const operations = operationsOf(app).filter(({ path }) => path.includes('{id}'));
    expect(new Set(operations.map(({ id }) => id))).toEqual(new Set(Object.keys(BODIES)));

    for (const { id, method, path } of operations) {
      const payload = BODIES[id];
      const options = {
        headers: { 'x-correlation-id': '3f0c2f43-9d0c-4b5e-8a4e-6f0e5f7a91c2' },
        ...(payload && { payload }),
      };
      const foreign = await stranger.send(method, path.replace('{id}', task.id), options);
      const missing = await stranger.send(method, path.replace('{id}', crypto.randomUUID()), options);
      expect([id, foreign.statusCode, foreign.json()]).toEqual([id, 404, missing.json()]);
      expect(foreign.json()).toMatchObject({ code: 'TASK_NOT_FOUND' });
    }
    expect((await owner.send('GET', `/tasks/${task.id}`)).json()).toEqual(task);
  });
});

describe('how long and how often a token can be used', () => {
  it('FR-04 stops accepting a token when it expires', async () => {
    const person = await Person.signUp(app.server);
    expect((await person.send('GET', '/tasks/summary')).statusCode).toBe(200);
    app.advance(15 * 60_000);
    expect((await person.send('GET', '/tasks/summary')).statusCode).toBe(401);
  });

  it('limits how much one person can ask for, without affecting the others', async () => {
    const [eager, calm] = [await Person.signUp(app.server), await Person.signUp(app.server)];
    const requests = Array.from({ length: REQUESTS_PER_MINUTE }, () => eager.send('GET', `/tasks/${task.id}`));
    expect(new Set((await Promise.all(requests)).map(({ statusCode }) => statusCode))).toEqual(new Set([404]));

    const rejected = await eager.send('GET', '/tasks/summary');
    expect(rejected.statusCode).toBe(429);
    expect(rejected.json()).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(Number(rejected.headers['retry-after'])).toBeGreaterThan(0);
    expect((await calm.send('GET', '/tasks/summary')).statusCode).toBe(200);
  });
});
