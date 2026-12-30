import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { showOnDesktop, showOnPhone } from '../../../tests/browser.ts';
import { NOW, serveTasks, storedTask, SUMMARY, summaryOf, TASK, taskId, TASKS } from '../../../tests/tasks-api.ts';
import { findDetail, findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const inProgress = storedTask(1, 'in_progress', { title: 'Preparar la demo', description: 'Con datos\nde ejemplo' });
const pending = storedTask(2, 'pending', { title: 'Comprar pan' });
const completed = storedTask(3, 'completed', { title: 'Pagar la luz' });
const tasks = [inProgress, pending, completed];
const addressOf = (number: number, query = '') => `/tasks/${taskId(number)}${query}`;

/** Las otras personas y lo que ya se eliminó responden igual. */
const missingTitle = 'Esta página no existe';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FR-07 next to the list', () => {
  test('the first one is shown until another is chosen', async () => {
    serveTasks(tasks);
    const { user, address } = openTasks();
    await findDetail('Preparar la demo');
    expect(address()).toBe('/tasks');

    await user.click(screen.getByRole('link', { name: 'Comprar pan' }));

    await findDetail('Comprar pan');
    expect(address()).toBe(addressOf(2));
    expect(screen.getByRole('link', { name: 'Comprar pan' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'Preparar la demo' })).not.toHaveAttribute('aria-current');
  });

  test.each([
    ['in progress', 1, ['Creada', 'Empezada', 'Lleva', 'Tu promedio']],
    ['pending', 2, ['Creada', 'Espera', 'Tu promedio']],
    ['completed', 3, ['Creada', 'Completada', 'Tardó', 'Tu promedio']],
  ])('one %s has the dates of its status', async (_case, number, facts) => {
    serveTasks(tasks);
    openTasks(addressOf(number));

    const detail = await findDetail(tasks[number - 1]?.title ?? '');

    expect(detail.getAllByRole('term').map((term) => term.textContent)).toEqual(facts);
  });

  test('another group starts with its first task', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    await findDetail('Preparar la demo');

    await user.click(screen.getByRole('link', { name: 'Ver la tarea completada' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Pagar la luz' })).toBeVisible();
  });
});

describe('FR-07 the numbers next to the list', () => {
  test('says how long it takes next to the average', async () => {
    serveTasks(tasks);
    openTasks(addressOf(2));

    const detail = await findDetail('Comprar pan');

    // Espera desde hace 3 horas, y la única completada tomó 3 y media.
    expect(detail.getAllByRole('definition').map((value) => value.textContent.replaceAll('\u00a0', ' '))).toEqual([
      expect.stringMatching(/^hoy, \d\d:20$/),
      '3 h',
      '3 h 30 min',
    ]);
  });

  test('BR-08 without completed tasks there is no average', async () => {
    serveTasks([pending]);
    openTasks();

    const detail = await findDetail('Comprar pan');

    expect(detail.queryByText('Tu promedio')).not.toBeInTheDocument();
    expect(detail.getByText('0 de 1 completadas')).toBeVisible();
  });

  test.each([
    [0, 0],
    [1, 1],
  ])('FR-14 with %i of 300 completed its ring has %i arcs', async (count, arcs) => {
    serveTasks([pending]);
    api.use(http.get(SUMMARY, () => HttpResponse.json({ ...summaryOf([pending]), total: 300, completed: count })));
    openTasks();

    const detail = await findDetail('Comprar pan');

    const summary = detail.getByText(`${count} de 300 completadas`).closest('.completed-summary');
    expect(summary?.querySelectorAll('.ring__arc')).toHaveLength(arcs);
  });
});

describe('FR-07 next to the list, from its address', () => {
  test('a task that is not in the list is asked on its own', async () => {
    serveTasks(tasks);
    openTasks(addressOf(3));

    await findDetail('Pagar la luz');

    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
  });

  test('FR-18 if it cannot be loaded the list is still there, and it can be retried', async () => {
    serveTasks(tasks);
    // Solo esta tarea: al resumen, que se parece en la dirección, le toca su propia respuesta.
    api.use(http.get(`${TASKS}/${taskId(3)}`, () => problem(500, 'INTERNAL_ERROR'), { once: true }));
    const { user } = openTasks(addressOf(3));

    const failure = await findDetail('No se pudo cargar esta tarea');
    expect(failure.getByText('Código del error: 7F3A-91C2')).toBeVisible();
    expect(listedTitles()).toHaveLength(2);
    await user.click(failure.getByRole('button', { name: 'Volver a cargar' }));

    await findDetail('Pagar la luz');
  });
});

test('FR-09 editing the first task does not leave a step to go back through', async () => {
  serveTasks(tasks);
  const { user, address, goBack } = openTasks('/tasks', ['/tasks?status=pending']);
  await findDetail('Preparar la demo');

  await user.click(screen.getByRole('button', { name: 'Editar' }));
  expect(address()).toBe(addressOf(1));
  await goBack();

  expect(address()).toBe('/tasks?status=pending');
});

describe('FR-11 an address that does not lead to a task of this person', () => {
  test.each([
    ['of another person, or already deleted', addressOf(99)],
    ['that nobody wrote', '/tasks/summary'],
  ])('%s says that it does not exist', async (_case, path) => {
    serveTasks(tasks);
    const { user, address } = openTasks(path);

    expect(await screen.findByRole('heading', { level: 1, name: missingTitle })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Ir a mis tareas' }));

    await findGroup(/^En curso 1$/);
    expect(address()).toBe('/tasks');
  });

  test('is not remembered: the list opens with its first task', async () => {
    serveTasks(tasks);
    const { user } = openTasks(addressOf(99));

    await user.click(await screen.findByRole('link', { name: 'Ir a mis tareas' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Preparar la demo' })).toBeVisible();
  });

  test('a text that is not an id never reaches the API', async () => {
    serveTasks(tasks);
    const asked: string[] = [];
    api.use(
      http.get('*', ({ request }) => {
        asked.push(new URL(request.url).pathname);
        return undefined;
      }),
    );

    openTasks('/tasks/..%2Fsessions');
    await screen.findByRole('heading', { level: 1, name: missingTitle });

    expect(asked.filter((path) => path.includes('sessions'))).toEqual([]);
  });
});

describe('FR-07 a task deleted in another place while it is seen', () => {
  test('is said, and the next one takes its place', async () => {
    const { shelf } = serveTasks(tasks);
    const { queryClient, address } = openTasks(addressOf(2));
    await findDetail('Comprar pan');
    shelf.remove(taskId(2));

    await act(async () => queryClient.invalidateQueries({ queryKey: ['tasks', 'detail'] }));

    await waitFor(() => {
      expect(announced('alert')).toBe('«Comprar pan» ya no existe');
    });
    await findDetail('Preparar la demo');
    expect(address()).toBe('/tasks');
    await waitFor(() => {
      expect(listedTitles()).toEqual(['Preparar la demo']);
    });
  });
});

test('FR-18 a task that cannot be read again stays, and it is said that it may be old', async () => {
  serveTasks(tasks);
  const { queryClient } = openTasks();
  await findDetail('Preparar la demo');
  api.use(http.get(TASK, () => problem(500, 'INTERNAL_ERROR'), { once: true }));

  await act(async () => queryClient.invalidateQueries({ queryKey: ['tasks', 'detail'] }));

  await waitFor(() => {
    expect(announced('alert')).toContain('No se pudo poner al día la lista.');
  });
  await findDetail('Preparar la demo');
});

function startOnPhone(): void {
  beforeEach(() => {
    showOnPhone();
  });
}

describe('FR-07 on a phone', () => {
  startOnPhone();

  test('only the list is seen, and no task is chosen for the person', async () => {
    serveTasks(tasks);
    openTasks();

    await findGroup(/^En curso 1$/);

    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Preparar la demo' })).not.toHaveAttribute('aria-current');
  });

  test('a task is a page of its own, and going back continues on its row', async () => {
    serveTasks(tasks);
    const { user, address } = openTasks('/tasks?search=pan');
    await user.click(await screen.findByRole('link', { name: 'Comprar pan' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Comprar pan' })).toHaveFocus();
    });
    expect(document.title).toBe('Comprar pan | TaskFlow');
    expect(listedTitles()).toEqual([]);

    await user.click(screen.getByRole('link', { name: 'Tareas' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Comprar pan' })).toHaveFocus();
    });
    expect(address()).toBe('/tasks?search=pan');
  });
});

describe('FR-07 while it loads on a phone', () => {
  startOnPhone();

  test('going back before it loads continues on its row too', async () => {
    serveTasks(tasks);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(`${TASKS}/${pending.id}`, async () => {
        await untilReleased;
        return undefined;
      }),
    );
    const { user, queryClient } = openTasks(addressOf(2));
    // La lista ya llegó, y solo falta la tarea.
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(1);
    });

    await user.click(await screen.findByRole('link', { name: 'Tareas' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Comprar pan' })).toHaveFocus();
    });
    release();
  });

  test('NFR-06 while it loads the page already has a title', async () => {
    serveTasks(tasks);
    openTasks(addressOf(3));

    expect(await screen.findByRole('heading', { level: 1, name: 'Cargando la tarea' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Pagar la luz' })).toBeVisible();
  });

  test('FR-18 a page that failed takes the focus, so that it is read', async () => {
    api.use(
      http.get(TASK, () => HttpResponse.error()),
      http.get(`${TASKS}/summary`, () => HttpResponse.error()),
      http.get(TASKS, () => HttpResponse.error()),
    );
    openTasks(addressOf(3));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'No se pudo cargar esta tarea' })).toHaveFocus();
    });
  });
});

describe('FR-07 from a phone to a wider window', () => {
  startOnPhone();

  test('on a wider window the list comes back next to it', async () => {
    serveTasks(tasks);
    openTasks(addressOf(2));
    await screen.findByRole('heading', { level: 1, name: 'Comprar pan' });

    act(showOnDesktop);

    await findDetail('Comprar pan');
    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
  });

  test('on a wider window, who was in the list goes on where they were', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    await user.click(await screen.findByRole('link', { name: 'Comprar pan' }));
    await user.click(await screen.findByRole('link', { name: 'Tareas' }));
    const row = await screen.findByRole('link', { name: 'Comprar pan' });
    await waitFor(() => {
      expect(row).toHaveFocus();
    });

    act(showOnDesktop);

    await findDetail('Comprar pan');
    expect(row).toHaveFocus();
  });
});
