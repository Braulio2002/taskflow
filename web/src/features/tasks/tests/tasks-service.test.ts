import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test } from 'vitest';
import { api, marisol, problem, sessionOf } from '../../../tests/api.ts';
import { schemaOf } from '../../../tests/contract.ts';
import { serveTasks, storedTask, SUMMARY, TASK, taskId, TASKS } from '../../../tests/tasks-api.ts';
import { sessionStore } from '../../accounts/index.ts';
import {
  changeTaskStatus,
  createTask,
  deleteTask,
  fetchTask,
  fetchTasks,
  fetchTaskSummary,
  updateTask,
} from '../services/tasks.service.ts';

const { signal } = new AbortController();
const content = { title: 'Comprar pan', description: 'Dos integrales' };
const id = taskId(1);

beforeEach(() => {
  sessionStore.open(sessionOf(marisol));
});

describe('what the web sends follows the contract of the API', () => {
  test('FR-05 to create a task, with the key of the send', async () => {
    const { received } = serveTasks([]);

    await createTask(content, 'key-1');

    expect(received).toEqual([{ method: 'POST', path: TASKS, body: content, idempotencyKey: 'key-1' }]);
    expect(schemaOf('NewTaskInput').safeParse(received[0]?.body).error).toBeUndefined();
  });

  test('FR-09 to edit it, with the version that was being edited', async () => {
    const { received } = serveTasks([storedTask(1, 'pending', { version: 4 })]);

    await updateTask(id, 4, content);

    expect(received[0]).toMatchObject({ method: 'PATCH', path: `${TASKS}/${id}`, body: { ...content, version: 4 } });
    expect(schemaOf('TaskEditionInput').safeParse(received[0]?.body).error).toBeUndefined();
  });

  test('FR-08 to change its status', async () => {
    const { received } = serveTasks([storedTask(1, 'pending')]);

    await changeTaskStatus(id, 'in_progress');

    expect(received[0]).toMatchObject({
      method: 'PUT',
      path: `${TASKS}/${id}/status`,
      body: { status: 'in_progress' },
    });
    expect(schemaOf('TaskStatusChangeInput').safeParse(received[0]?.body).error).toBeUndefined();
  });
});

describe('FR-06 the tasks of a status', () => {
  test('are asked by pages, with what is searched only if something is', async () => {
    const queries: string[] = [];
    api.use(
      http.get(TASKS, ({ request }) => {
        queries.push(new URL(request.url).search);
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
    );

    await fetchTasks({ status: 'pending', search: '', cursor: null }, signal);
    await fetchTasks({ status: 'completed', search: 'año & más', cursor: 'next' }, signal);

    expect(queries).toEqual([
      '?status=pending&limit=50',
      '?status=completed&limit=50&search=a%C3%B1o+%26+m%C3%A1s&cursor=next',
    ]);
  });

  test('bring the dates of their status, ready to use', async () => {
    serveTasks([storedTask(1, 'completed'), storedTask(2, 'completed')], { pageSize: 1 });

    const page = await fetchTasks({ status: 'completed', search: '', cursor: null }, signal);

    expect(page).toEqual({
      nextCursor: '1',
      tasks: [
        {
          id,
          title: 'Tarea 1',
          description: '',
          status: 'completed',
          version: 1,
          createdAt: new Date('2026-12-28T12:20:00.000Z'),
          completedAt: new Date('2026-12-28T13:50:00.000Z'),
        },
      ],
    });
  });
});

describe('FR-06 the tasks of a status that break the contract', () => {
  test.each([
    ['one in progress without its start', { ...storedTask(1, 'in_progress'), startedAt: null }],
    ['one completed without its end', { ...storedTask(1, 'completed'), completedAt: null }],
    ['a status that does not exist', { ...storedTask(1, 'pending'), status: 'archived' }],
    ['a date that is not one', { ...storedTask(1, 'pending'), createdAt: 'yesterday' }],
  ])('are rejected if the API answers with %s', async (_case, answer) => {
    api.use(http.get(TASK, () => HttpResponse.json(answer)));

    await expect(fetchTask(id)).rejects.toThrow('unexpected-response');
  });
});

describe('FR-07 the summary', () => {
  test('gives the average in milliseconds', async () => {
    serveTasks([storedTask(1, 'completed'), storedTask(2, 'pending')]);

    await expect(fetchTaskSummary('', signal)).resolves.toEqual({
      total: 2,
      counts: { in_progress: 0, pending: 1, completed: 1 },
      averageMs: 5_400_000,
    });
  });

  test('BR-08 has no average without completed tasks', async () => {
    serveTasks([storedTask(1, 'pending')]);

    await expect(fetchTaskSummary('', signal)).resolves.toMatchObject({ averageMs: undefined });
  });

  test('FR-06 of a search counts only what it found', async () => {
    let query = '';
    api.use(
      http.get(SUMMARY, ({ request }) => {
        query = new URL(request.url).search;
        return HttpResponse.json({ total: 0, pending: 0, inProgress: 0, completed: 0, averageResolutionSeconds: null });
      }),
    );

    await fetchTaskSummary('año', signal);

    expect(query).toBe('?search=a%C3%B1o');
  });
});

describe('FR-10 deleting', () => {
  test('a task that is already gone ended well', async () => {
    serveTasks([]);

    await expect(deleteTask(id)).resolves.toBeUndefined();
  });

  test('any other failure is still a failure', async () => {
    api.use(http.delete(TASK, () => problem(500, 'INTERNAL_ERROR')));

    await expect(deleteTask(id)).rejects.toThrow('INTERNAL_ERROR');
  });
});
