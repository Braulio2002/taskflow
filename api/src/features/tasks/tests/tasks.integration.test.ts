import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Person, type TaskView } from '../../../../tests/support/person.ts';
import { TASKS_PER_PERSON, TestApp } from '../../../../tests/support/test-app.ts';

let app: TestApp;
let person: Person;
beforeAll(async () => {
  app = await TestApp.start();
});
beforeEach(async () => {
  person = await Person.signUp(app.server);
});
afterAll(async () => {
  await app.stop();
});

interface Page {
  readonly items: readonly TaskView[];
  readonly nextCursor: string | null;
}

async function list(query: string): Promise<Page> {
  const response = await person.send('GET', `/tasks?${query}`);
  expect(response.statusCode).toBe(200);
  return response.json<Page>();
}

const titlesOf = ({ items }: Page): string[] => items.map(({ title }) => title);

interface StoredEvent {
  readonly sequence: string;
  readonly event_type: string;
  readonly correlation_id: string;
}

async function storedEvents(): Promise<StoredEvent[]> {
  const { rows } = await sql<StoredEvent>`
    SELECT sequence, event_type, correlation_id FROM outbox_events WHERE user_id = ${person.id} ORDER BY id`.execute(
    app.database,
  );
  return rows;
}

describe('POST /tasks', () => {
  it('FR-05 creates a pending task', async () => {
    const response = await person.send('POST', '/tasks', { payload: { title: ' Llamar ', description: 'Hoy\r\nsí' } });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: expect.any(String) as string,
      title: 'Llamar',
      description: 'Hoy\nsí',
      status: 'pending',
      createdAt: app.now.toISOString(),
      startedAt: null,
      completedAt: null,
      version: 1,
    });
  });

  it('FR-05 shows the error of each field', async () => {
    const response = await person.send('POST', '/tasks', {
      payload: { title: ' ', description: 'a\u0000b', status: 'completed' },
      headers: { 'idempotency-key': 'x' },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      errors: [
        { field: 'title', code: 'TITLE_REQUIRED' },
        { field: 'description', code: 'DESCRIPTION_HAS_INVALID_CHARACTERS' },
        { field: 'status', code: 'UNKNOWN_FIELD' },
      ],
    });
  });
});

describe('POST /tasks with an idempotency key', () => {
  it('FR-05 the same request sent twice at once creates one task and one event', async () => {
    const request = { payload: { title: 'Llamar' }, headers: { 'idempotency-key': crypto.randomUUID() } };
    const responses = await Promise.all([
      person.send('POST', '/tasks', request),
      person.send('POST', '/tasks', request),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort((a, b) => a - b)).toEqual([200, 201]);
    expect(responses[0].json()).toEqual(responses[1].json());
    expect(await storedEvents()).toHaveLength(1);
  });

  it('FR-05 explains why it cannot use an idempotency key', async () => {
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const { id } = (await person.send('POST', '/tasks', { payload: { title: 'Llamar' }, headers })).json<TaskView>();

    for (const payload of [{ title: 'Escribir' }, { title: 'Llamar', description: 'Antes de las seis' }]) {
      const withOtherText = await person.send('POST', '/tasks', { payload, headers });
      expect([withOtherText.statusCode, withOtherText.json()]).toMatchObject([422, { code: 'IDEMPOTENCY_KEY_REUSED' }]);
    }

    await person.send('DELETE', `/tasks/${id}`);
    const deleted = await person.send('POST', '/tasks', { payload: { title: 'Llamar' }, headers });
    expect([deleted.statusCode, deleted.json()]).toMatchObject([409, { code: 'TASK_ALREADY_DELETED' }]);

    const invalid = await person.send('POST', '/tasks', {
      payload: { title: 'Llamar' },
      headers: { 'idempotency-key': 'x' },
    });
    expect(invalid.json()).toMatchObject({ errors: [{ field: 'idempotency-key', code: 'IDEMPOTENCY_KEY_INVALID' }] });
  });

  it('FR-11 the key of one person means nothing to another', async () => {
    const request = { payload: { title: 'Llamar' }, headers: { 'idempotency-key': crypto.randomUUID() } };
    const mine = await person.send('POST', '/tasks', request);
    const theirs = await (await Person.signUp(app.server)).send('POST', '/tasks', request);
    expect(theirs.statusCode).toBe(201);
    expect(theirs.json<TaskView>().id).not.toBe(mine.json<TaskView>().id);
  });
});

describe('POST /tasks when the person cannot create', () => {
  it('BR-10 with one place left, only one of two requests at once gets it', async () => {
    await sql`
      INSERT INTO tasks (id, user_id, title, title_search, description, status, created_at, updated_at, version)
      SELECT uuidv7(), ${person.id}, 'Tarea ' || number, 'tarea ' || number, '', 'pending', now(), now(), 1
      FROM generate_series(1, ${TASKS_PER_PERSON - 1}::int) AS number`.execute(app.database);
    const responses = await Promise.all(
      ['Una', 'Otra'].map(async (title) => person.send('POST', '/tasks', { payload: { title } })),
    );
    expect(responses.map(({ statusCode }) => statusCode).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(responses.find(({ statusCode }) => statusCode === 409)?.json()).toMatchObject({
      code: 'TASK_LIMIT_REACHED',
    });

    const someoneElse = await Person.signUp(app.server);
    expect((await someoneElse.send('POST', '/tasks', { payload: { title: 'Llamar' } })).statusCode).toBe(201);
  });

  it('FR-05 a token whose account no longer exists cannot create anything', async () => {
    await sql`DELETE FROM users WHERE id = ${person.id}`.execute(app.database);
    const response = await person.send('POST', '/tasks', { payload: { title: 'Llamar' } });
    expect([response.statusCode, response.json()]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });
});

describe('GET /tasks', () => {
  it('FR-06 pages from newest to oldest, without repeating or skipping when a new one arrives', async () => {
    // Las dos primeras se crean en el mismo milisegundo: el orden entre ellas también tiene que ser estable.
    for (const title of ['1', '2']) await person.createTask(title);
    for (const title of ['3', '4', '5']) {
      app.advance(1);
      await person.createTask(title);
    }
    const first = await list('status=pending&limit=2');
    app.advance(1);
    await person.createTask('6');
    const second = await list(`status=pending&limit=2&cursor=${String(first.nextCursor)}`);
    const third = await list(`status=pending&limit=2&cursor=${String(second.nextCursor)}`);

    expect([titlesOf(first), titlesOf(second)[0]]).toEqual([['5', '4'], '3']);
    expect(new Set([titlesOf(second)[1], ...titlesOf(third)])).toEqual(new Set(['1', '2']));
    expect(third.nextCursor).toBeNull();
  });

  it('FR-06 a last page that is full does not promise another one', async () => {
    for (const title of ['1', '2']) await person.createTask(title);
    expect((await list('status=pending&limit=2')).nextCursor).toBeNull();
  });

  it('FR-06 shows only the tasks of the status it was asked for', async () => {
    const { id } = await person.createTask('Empezada');
    await person.createTask('Pendiente');
    await person.moveTask(id, 'in_progress');
    expect(titlesOf(await list('status=in_progress'))).toEqual(['Empezada']);
    expect(titlesOf(await list('status=pending'))).toEqual(['Pendiente']);
    expect(titlesOf(await list('status=completed'))).toEqual([]);
  });
});

describe('GET /tasks with a search', () => {
  it.each([
    ['REUNION', ['Reunión con el año']],
    ['año', ['Reunión con el año']],
    ['ano', []],
    ['0% _', ['100% _listo_']],
    ['%', ['100% _listo_']],
    ["'; DROP TABLE tasks; --", []],
  ])('FR-06 searching «%s» finds %j', async (text, expected) => {
    await person.createTask('Reunión con el año');
    await person.createTask('100% _listo_');
    expect(titlesOf(await list(`status=pending&search=${encodeURIComponent(text)}`))).toEqual(expected);
  });

  it('FR-06 finds a task by its new title after editing it', async () => {
    const { id } = await person.createTask('Llamar');
    await person.send('PATCH', `/tasks/${id}`, { payload: { version: 1, title: 'Visitar' } });
    expect(titlesOf(await list('status=pending&search=visitar'))).toEqual(['Visitar']);
    expect(titlesOf(await list('status=pending&search=llamar'))).toEqual([]);
  });

  it('FR-06 a page of one filter does not continue another', async () => {
    for (const title of ['1', '2']) await person.createTask(title);
    const { nextCursor } = await list('status=pending&limit=1');
    const response = await person.send('GET', `/tasks?status=completed&cursor=${String(nextCursor)}`);
    expect(response.json()).toMatchObject({ errors: [{ field: 'cursor', code: 'CURSOR_INVALID' }] });
  });

  it.each([
    ['', 'status'],
    ['status=other', 'status'],
    ['status=pending&limit=0', 'limit'],
    ['status=pending&limit=101', 'limit'],
    ['status=pending&cursor=abc', 'cursor'],
    ['status=pending&search=%00', 'search'],
    ['status=pending&order=title', 'order'],
  ])('FR-06 rejects «%s» because of the field %s', async (query, field) => {
    const response = await person.send('GET', `/tasks?${query}`);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ errors: [{ field }] });
  });
});

describe('GET /tasks/summary', () => {
  it('FR-06 BR-03 counts by status and averages from creation to completion', async () => {
    const [quick, slow, started] = [
      await person.createTask('Informe corto'),
      await person.createTask('Informe largo'),
      await person.createTask('Llamar'),
    ];
    await person.createTask('Escribir');
    app.advance(1500);
    await person.moveTask(quick.id, 'in_progress', 'completed');
    await person.moveTask(started.id, 'in_progress');
    app.advance(2000);
    await person.moveTask(slow.id, 'in_progress', 'completed');

    expect((await person.send('GET', '/tasks/summary')).json()).toEqual({
      total: 4,
      pending: 1,
      inProgress: 1,
      completed: 2,
      averageResolutionSeconds: 2,
    });
    expect((await person.send('GET', '/tasks/summary?search=corto')).json()).toEqual({
      total: 1,
      pending: 0,
      inProgress: 0,
      completed: 1,
      averageResolutionSeconds: 1,
    });
  });

  it('FR-06 is all zeros for someone without tasks', async () => {
    const zeros = { total: 0, pending: 0, inProgress: 0, completed: 0, averageResolutionSeconds: null };
    expect((await person.send('GET', '/tasks/summary')).json()).toEqual(zeros);
  });
});

describe('the steps of /tasks/{id}', () => {
  it('FR-08 goes through all its steps, with the date of each one', async () => {
    const { id } = await person.createTask('Llamar');
    const move = async (status: string): Promise<object> =>
      (await person.send('PUT', `/tasks/${id}/status`, { payload: { status } })).json();
    const startedAt = app.now.toISOString();
    expect(await move('in_progress')).toMatchObject({ status: 'in_progress', startedAt, completedAt: null });
    app.advance(1000);
    const completed = await move('completed');
    expect(completed).toMatchObject({ startedAt, completedAt: app.now.toISOString(), version: 3 });
    expect((await person.send('GET', `/tasks/${id}`)).json()).toEqual(completed);
  });

  it('BR-01 answers 409 to a step that is not allowed', async () => {
    const { id } = await person.createTask('Llamar');
    const response = await person.send('PUT', `/tasks/${id}/status`, { payload: { status: 'completed' } });
    expect([response.statusCode, response.json()]).toMatchObject([409, { code: 'TRANSITION_NOT_ALLOWED' }]);
  });

  it('FR-08 completing twice at once leaves one event', async () => {
    const { id } = await person.createTask('Llamar');
    await person.moveTask(id, 'in_progress');
    const complete = { payload: { status: 'completed' } };
    const responses = await Promise.all([
      person.send('PUT', `/tasks/${id}/status`, complete),
      person.send('PUT', `/tasks/${id}/status`, complete),
    ]);
    expect(responses.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
    expect(responses[0].json()).toEqual(responses[1].json());
    expect((await storedEvents()).map(({ event_type: type }) => type)).toEqual([
      'task.created',
      'task.status-changed',
      'task.status-changed',
    ]);
  });
});

describe('/tasks/{id}', () => {
  it('FR-09 of two editions at once, one is saved and the other is told about it', async () => {
    const { id, version } = await person.createTask('Llamar');
    const responses = await Promise.all(
      ['Escribir', 'Visitar'].map((title) => person.send('PATCH', `/tasks/${id}`, { payload: { version, title } })),
    );
    expect(responses.map(({ statusCode }) => statusCode).sort((a, b) => a - b)).toEqual([200, 409]);
    const rejected = responses.find(({ statusCode }) => statusCode === 409);
    expect(rejected?.json()).toMatchObject({ code: 'TASK_CHANGED_MEANWHILE' });
  });

  it('FR-09 can empty the description, and needs something to change', async () => {
    const { id } = await person.createTask('Llamar', { description: 'Hoy' });
    const emptied = await person.send('PATCH', `/tasks/${id}`, { payload: { version: 1, description: '' } });
    expect(emptied.json()).toMatchObject({ title: 'Llamar', description: '', version: 2 });
    const empty = await person.send('PATCH', `/tasks/${id}`, { payload: { version: 2 } });
    expect(empty.json()).toMatchObject({ errors: [{ field: 'body', code: 'NOTHING_TO_CHANGE' }] });
  });

  it('FR-10 deletes the task for good', async () => {
    const { id } = await person.createTask('Llamar');
    const response = await person.send('DELETE', `/tasks/${id}`);
    expect([response.statusCode, response.body]).toEqual([204, '']);
    expect((await person.send('DELETE', `/tasks/${id}`)).statusCode).toBe(404);
    expect((await person.send('GET', '/tasks/summary')).json()).toMatchObject({ total: 0 });
  });

  it('FR-07 rejects an address that is not a task', async () => {
    const response = await person.send('GET', '/tasks/123');
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ errors: [{ field: 'id' }] });
  });
});

describe('what the worker will know', () => {
  it('FR-12 numbers the changes of each person without gaps, with the code of the request that made them', async () => {
    const correlationId = crypto.randomUUID();
    const headers = { 'x-correlation-id': correlationId };
    const requests = Array.from({ length: 12 }, (_, index) =>
      person.send('POST', '/tasks', { payload: { title: `Tarea ${String(index)}` }, headers }),
    );
    await Promise.all(requests);
    const events = await storedEvents();
    expect(events.map(({ sequence }) => Number(sequence))).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
    expect(new Set(events.map((event) => event.correlation_id))).toEqual(new Set([correlationId]));
  });

  it('BR-06 changing only the description does not use a number', async () => {
    const { id } = await person.createTask('Llamar');
    await person.send('PATCH', `/tasks/${id}`, { payload: { version: 1, description: 'Hoy' } });
    await person.send('PATCH', `/tasks/${id}`, { payload: { version: 2, title: 'Escribir' } });
    expect(await storedEvents()).toMatchObject([
      { sequence: '1', event_type: 'task.created' },
      { sequence: '2', event_type: 'task.edited' },
    ]);
  });
});

describe('privacy', () => {
  it('what a person writes or searches never reaches the logs', async () => {
    const secret = 'Terapia con la doctora';
    await person.createTask(secret, { description: secret });
    await list(`status=pending&search=${encodeURIComponent(secret)}`);
    expect(app.logs.text).toContain('/api/v1/tasks');
    expect(app.logs.text.toLowerCase()).not.toContain('terapia');
  });
});
