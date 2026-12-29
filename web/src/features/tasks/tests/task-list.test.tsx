import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { NOW, serveTasks, storedTask, summaryOf, SUMMARY, TASKS, type StoredTask } from '../../../tests/tasks-api.ts';
import { findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const several = (status: StoredTask['status'], first: number, count: number): StoredTask[] =>
  Array.from({ length: count }, (_item, index) => storedTask(first + index, status));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FR-06 the list', () => {
  test('shows all in progress, six pending and the completed ones folded', async () => {
    serveTasks([...several('in_progress', 1, 7), ...several('pending', 11, 8), ...several('completed', 21, 3)]);
    openTasks();

    await findGroup(/^En curso 7$/);

    expect(listedTitles()).toEqual([
      ...several('in_progress', 1, 7).map((task) => task.title),
      ...several('pending', 11, 6).map((task) => task.title),
    ]);
    expect(screen.getByRole('link', { name: 'Ver las 8 pendientes' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver las 3 completadas' })).toBeVisible();
  });

  test('says the day, and the tab says which page it is', async () => {
    serveTasks([storedTask(1, 'pending')]);
    openTasks();

    expect(await screen.findByRole('heading', { level: 1, name: 'Lunes 28 de diciembre' })).toBeVisible();
    expect(document.title).toBe('Tareas | TaskFlow');
  });

  test('FR-07 says next to each task how long it waits, goes or took', async () => {
    serveTasks([storedTask(1, 'in_progress'), storedTask(2, 'pending'), storedTask(3, 'completed')]);
    openTasks('/tasks?search=tarea');
    await findGroup(/^Completadas/);

    const times = screen.getAllByRole('listitem').map((row) => row.lastElementChild?.textContent);

    expect(times.map((time) => time?.replaceAll('\u00a0', ' '))).toEqual([
      'Lleva 1 h',
      'Espera 3 h',
      'Tardó 3 h 30 min',
    ]);
  });

  test('times go forward by themselves', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
    serveTasks([storedTask(1, 'pending')]);
    openTasks();
    const pending = await findGroup(/^Pendientes/);
    expect(pending.getByText('2 h')).toBeVisible();

    vi.advanceTimersByTime(60_000);

    expect(await pending.findByText('2 h 1 min')).toBeVisible();
  });
});

describe('FR-06 the groups of the list', () => {
  test('a group can be seen complete, and there is a way back', async () => {
    serveTasks([storedTask(1, 'in_progress'), ...several('pending', 11, 8)]);
    const { user, address } = openTasks();
    await user.click(await screen.findByRole('link', { name: 'Ver las 8 pendientes' }));

    await waitFor(() => {
      expect(listedTitles()).toHaveLength(8);
    });
    expect(address()).toBe('/tasks?status=pending');
    expect(screen.queryByRole('heading', { name: /^En curso/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ver todas las tareas' }));

    await findGroup(/^En curso 1$/);
    expect(address()).toBe('/tasks');
  });

  test('when all is completed the group stays folded, and the last one created is next to it', async () => {
    serveTasks(several('completed', 1, 2));
    openTasks();

    expect(await screen.findByRole('heading', { level: 2, name: 'Tarea 1' })).toBeVisible();
    expect(listedTitles()).toEqual([]);
  });
});

/** Detiene la próxima lectura de una lista, para que algo pase mientras tanto. */
function holdNextList(): () => void {
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.get(
      TASKS,
      async () => {
        await untilReleased;
        return undefined;
      },
      { once: true },
    ),
  );
  return release;
}

const fourPending = several('pending', 1, 4);

describe('FR-06 a list that changes while it goes on', () => {
  test('waits while it is brought up to date: asking for more would leave it old', async () => {
    serveTasks(fourPending, { pageSize: 2 });
    const { user } = openTasks('/tasks?status=pending');
    const more = await screen.findByRole('button', { name: 'Ver más' });
    const release = holdNextList();

    await user.click(screen.getByRole('button', { name: 'Empezar Tarea 1' }));
    await waitFor(() => {
      expect(more).toHaveAttribute('aria-disabled', 'true');
    });
    // Nadie pidió más: no puede decir que las está trayendo.
    expect(more).toHaveAccessibleName('Ver más');
    await user.click(more);
    release();

    await waitFor(() => {
      expect(listedTitles()).toEqual(['Tarea 2', 'Tarea 3']);
    });
  });

  test('if a change arrives while it brings more, it is right and more can be asked again', async () => {
    serveTasks(fourPending, { pageSize: 2 });
    const { user } = openTasks('/tasks?status=pending');
    const more = await screen.findByRole('button', { name: 'Ver más' });
    const release = holdNextList();

    await user.click(more);
    await user.click(screen.getByRole('button', { name: 'Empezar Tarea 1' }));
    await waitFor(() => {
      expect(listedTitles()).toEqual(['Tarea 2', 'Tarea 3']);
    });
    release();
    await user.click(await screen.findByRole('button', { name: 'Ver más' }));

    await waitFor(() => {
      expect(listedTitles()).toEqual(['Tarea 2', 'Tarea 3', 'Tarea 4']);
    });
  });
});

describe('FR-06 a list that goes on', () => {
  test('brings the older ones, and the reading continues on the first of them', async () => {
    serveTasks(fourPending, { pageSize: 2 });
    const { user } = openTasks('/tasks?status=pending');
    await user.click(await screen.findByRole('button', { name: 'Ver más' }));

    const third = await screen.findByRole('link', { name: 'Tarea 3' });

    await waitFor(() => {
      expect(third).toHaveFocus();
    });
    expect(listedTitles()).toEqual(fourPending.map((task) => task.title));
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
  });

  test('says that it is loading, and pressing again asks nothing', async () => {
    serveTasks(fourPending, { pageSize: 2 });
    const { user } = openTasks('/tasks?status=pending');
    const more = await screen.findByRole('button', { name: 'Ver más' });
    const { untilReleased, release } = holdAnswer();
    const asked = vi.fn(async () => {
      await untilReleased;
      return HttpResponse.json({ items: fourPending.slice(2), nextCursor: null });
    });
    api.use(http.get(TASKS, asked));

    await user.click(more);
    expect(more).toHaveTextContent('Cargando más');
    expect(more).toHaveAttribute('aria-disabled', 'true');
    await user.click(more);
    release();
    await screen.findByRole('link', { name: 'Tarea 4' });

    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('FR-06 a list that cannot go on', () => {
  test('a failure is said in its place, keeps what was there and can be retried', async () => {
    serveTasks(fourPending, { pageSize: 2 });
    const { user } = openTasks('/tasks?status=pending');
    const more = await screen.findByRole('button', { name: 'Ver más' });
    api.use(http.get(TASKS, () => HttpResponse.error(), { once: true }));

    await user.click(more);

    await waitFor(() => {
      expect(announced('alert')).toBe('No se pudieron cargar más tareas.');
    });
    expect(listedTitles()).toEqual(['Tarea 1', 'Tarea 2']);
    expect(more).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('link', { name: 'Tarea 4' })).toBeVisible();
    expect(announced('alert')).toBe('');
  });
});

describe('FR-18 every state of the list', () => {
  test('while it loads, it says so', async () => {
    serveTasks([storedTask(1, 'pending')]);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(SUMMARY, async () => {
        await untilReleased;
        return HttpResponse.json(summaryOf([storedTask(1, 'pending')]));
      }),
    );
    openTasks();

    await waitFor(() => {
      expect(announced('status')).toBe('Cargando tus tareas');
    });
    expect(listedTitles()).toEqual([]);
    release();

    await findGroup(/^Pendientes/);
    expect(announced('status')).toBe('');
  });

  test('without tasks it invites to write the first one', async () => {
    serveTasks([]);
    openTasks();

    expect(await screen.findByRole('heading', { level: 2, name: 'Escribe tu primera tarea' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Nueva tarea' })).toBeVisible();
    expect(screen.queryByRole('complementary', { name: 'Detalle' })).not.toBeInTheDocument();
  });

  test('a failure of the server shows its code, and it can be loaded again', async () => {
    serveTasks([storedTask(1, 'pending')]);
    api.use(http.get(SUMMARY, () => problem(500, 'INTERNAL_ERROR'), { once: true }));
    const { user } = openTasks();

    expect(await screen.findByRole('heading', { name: 'No se pudieron cargar tus tareas' })).toBeVisible();
    expect(screen.getByText('Código del error: 7F3A-91C2')).toBeVisible();
    expect(announced('status')).toBe('No se pudieron cargar tus tareas');

    await user.click(screen.getByRole('button', { name: 'Volver a cargar' }));

    await findGroup(/^Pendientes 1$/);
  });
});

describe('FR-18 the list if it cannot be brought', () => {
  test('without connection there is no code, because nobody has it', async () => {
    api.use(
      http.get(SUMMARY, () => HttpResponse.error()),
      http.get(TASKS, () => HttpResponse.error()),
    );
    openTasks();

    expect(await screen.findByRole('heading', { name: 'No se pudieron cargar tus tareas' })).toBeVisible();
    expect(screen.queryByText(/^Código del error/)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Nueva tarea' })).not.toBeInTheDocument();
  });

  test('too many requests are a failure that can be retried', async () => {
    serveTasks([storedTask(1, 'pending')]);
    api.use(http.get(TASKS, () => problem(429, 'TOO_MANY_REQUESTS'), { once: true }));
    const { user } = openTasks();

    await user.click(await screen.findByRole('button', { name: 'Volver a cargar' }));

    expect(await screen.findByRole('link', { name: 'Tarea 1' })).toBeVisible();
  });

  test('if it cannot be brought up to date, what was there stays and it is said', async () => {
    serveTasks([storedTask(1, 'pending')]);
    const { user, queryClient } = openTasks();
    await findGroup(/^Pendientes 1$/);
    api.use(http.get(SUMMARY, () => HttpResponse.error(), { once: true }));

    await queryClient.invalidateQueries({ queryKey: ['tasks', 'summary'] });

    expect(await screen.findByText('No se pudo poner al día la lista.')).toBeVisible();
    expect(listedTitles()).toEqual(['Tarea 1']);

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.queryByText('No se pudo poner al día la lista.')).not.toBeInTheDocument();
    });
  });
});
