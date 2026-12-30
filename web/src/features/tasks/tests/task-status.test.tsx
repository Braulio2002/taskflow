import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { serveTasks, storedTask, SUMMARY, TASK, TASK_STATUS, taskId, TASKS } from '../../../tests/tasks-api.ts';
import { findDetail, findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const demo = storedTask(1, 'in_progress', { title: 'Preparar la demo' });
const bread = storedTask(2, 'pending', { title: 'Comprar pan' });
const light = storedTask(3, 'completed', { title: 'Pagar la luz' });
const tasks = [demo, bread, light];

describe('FR-08 each status offers only its steps', () => {
  test.each([
    ['pending', 2, ['Empezar tarea', 'Editar', 'Eliminar']],
    ['in progress', 1, ['Completar tarea', 'Editar', 'Volver a pendientes', 'Eliminar']],
    ['completed', 3, ['Reabrir tarea', 'Editar', 'Eliminar']],
  ])('BR-01 %s', async (_case, number, actions) => {
    serveTasks(tasks);
    openTasks(`/tasks/${taskId(number)}`);

    const detail = await findDetail(tasks[number - 1]?.title ?? '');

    expect(detail.getAllByRole('button').map((button) => button.textContent)).toEqual(actions);
  });
});

describe('FR-08 completing', () => {
  test('from the list moves the task, counts it and offers to undo it', async () => {
    const { received } = serveTasks(tasks);
    const { user } = openTasks();

    await user.click(await screen.findByRole('button', { name: 'Completar Preparar la demo' }));

    expect(await screen.findByText('Completaste «Preparar la demo»')).toBeVisible();
    expect(received).toMatchObject([{ method: 'PUT', body: { status: 'completed' } }]);
    await findGroup(/^Completadas 2$/);
    expect(listedTitles()).toEqual(['Comprar pan']);
    const detail = await findDetail('Preparar la demo');
    expect(detail.getByText('2 de 3 completadas')).toBeVisible();
    expect(detail.getByRole('button', { name: 'Reabrir tarea' })).toBeVisible();
  });
});

describe('FR-08 completing, and going back', () => {
  test('can be undone', async () => {
    const { received } = serveTasks(tasks);
    const { user } = openTasks();
    await user.click(await screen.findByRole('button', { name: 'Completar Preparar la demo' }));

    await user.click(await screen.findByRole('button', { name: 'Deshacer' }));

    await findGroup(/^En curso 1$/);
    expect(received.map(({ body }) => body)).toEqual([{ status: 'completed' }, { status: 'in_progress' }]);
    expect(screen.queryByText('Completaste «Preparar la demo»')).not.toBeInTheDocument();
    expect(announced('status')).toBe('«Preparar la demo» está en curso');
    // Quien deshizo con el teclado sigue en la tarea, y no al principio de la página.
    expect(screen.getByRole('link', { name: 'Preparar la demo' })).toHaveFocus();
  });

  test('while it is undone the notice stays, with the focus on its button', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    await user.click(await screen.findByRole('button', { name: 'Completar Preparar la demo' }));
    const undo = await screen.findByRole('button', { name: 'Deshacer' });
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.put(TASK_STATUS, async () => {
        await untilReleased;
        return undefined;
      }),
    );

    await user.click(undo);
    await waitFor(() => {
      expect(announced('status')).toContain('Guardando el cambio');
    });

    expect(undo).toHaveAttribute('aria-disabled', 'true');
    expect(undo).toHaveFocus();
    release();
    // Si no, ese cambio le llegaría a la prueba siguiente.
    await findGroup(/^En curso 1$/);
  });
});

describe('FR-08 while it is saved', () => {
  test('says that it is saving, and pressing again sends nothing', async () => {
    serveTasks(tasks);
    const { untilReleased, release } = holdAnswer();
    let sent = 0;
    api.use(
      http.put(TASK_STATUS, async () => {
        sent += 1;
        await untilReleased;
        return HttpResponse.json(storedTask(1, 'completed', { title: demo.title }));
      }),
    );
    const { user } = openTasks();
    const step = (await findDetail('Preparar la demo')).getByRole('button', { name: 'Completar tarea' });

    await user.dblClick(step);

    expect(step).toHaveTextContent('Guardando');
    expect(step).toHaveAttribute('aria-disabled', 'true');
    expect(step).toHaveFocus();
    expect(announced('status')).toBe('Guardando el cambio');
    // El círculo de la lista habla de la misma tarea.
    await user.click(screen.getByRole('button', { name: 'Guardando Preparar la demo' }));
    release();

    expect(await screen.findByText('Completaste «Preparar la demo»')).toBeVisible();
    expect(sent).toBe(1);
  });
});

describe('FR-08 the other steps', () => {
  test('going back to pending keeps the focus on the button that is still there', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    const detail = await findDetail('Preparar la demo');

    await user.click(detail.getByRole('button', { name: 'Volver a pendientes' }));

    expect(await detail.findByRole('button', { name: 'Empezar tarea' })).toHaveFocus();
    expect(announced('status')).toBe('«Preparar la demo» volvió a pendientes');
    await findGroup(/^Pendientes 2$/);
  });

  test.each([
    ['start', 2, 'Empezar tarea', '«Comprar pan» está en curso'],
    ['reopen', 3, 'Reabrir tarea', '«Pagar la luz» está en curso'],
  ])('to %s only says it to who cannot see it', async (_case, number, action, text) => {
    serveTasks(tasks);
    const { user } = openTasks(`/tasks/${taskId(number)}`);

    await user.click(await screen.findByRole('button', { name: action }));

    await waitFor(() => {
      expect(announced('status')).toBe(text);
    });
    await findGroup(/^En curso 2$/);
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();
  });

  test('changes of different tasks do not wait for each other', async () => {
    serveTasks(tasks);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.put(TASK_STATUS, async ({ params }) => {
        if (params.id !== demo.id) return undefined;
        await untilReleased;
        return problem(500, 'INTERNAL_ERROR');
      }),
    );
    const { user } = openTasks();

    await user.click(await screen.findByRole('button', { name: 'Completar Preparar la demo' }));
    await user.click(screen.getByRole('button', { name: 'Empezar Comprar pan' }));

    await findGroup(/^En curso 2$/);
    expect(screen.getByRole('button', { name: 'Guardando Preparar la demo' })).toBeVisible();
    release();
    expect(await screen.findByText('No se guardó. Sigue en curso.')).toBeVisible();
  });
});

/** Las listas y las cifras se piden a la vez, y cada respuesta llega por su cuenta. Esta llega al final. */
function holdRead(part: string): () => void {
  const { untilReleased, release } = holdAnswer();
  const hold = async ({ request }: { readonly request: Request }): Promise<undefined> => {
    if (request.url.includes(part)) await untilReleased;
  };
  api.use(http.get(TASKS, hold), http.get(SUMMARY, hold));
  return release;
}

describe('FR-08 what is seen changes only once', () => {
  test.each([
    ['the group it left', 'status=pending'],
    ['the group it went to', 'status=in_progress'],
    ['the summary', '/summary'],
  ])('NFR-06 if %s arrives last, the focus goes on in the row of the task', async (_case, part) => {
    serveTasks(tasks);
    const { user, queryClient } = openTasks();
    const start = await screen.findByRole('button', { name: 'Empezar Comprar pan' });
    const release = holdRead(part);

    start.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(1);
    });
    // Ni desaparece ni se ve en dos grupos.
    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
    expect(start).toHaveFocus();
    release();

    await findGroup(/^En curso 2$/);
    expect(screen.getByRole('link', { name: 'Comprar pan' })).toHaveFocus();
  });

  test('completing the last one does not empty the list while the completed ones arrive', async () => {
    serveTasks([demo]);
    const { user, queryClient } = openTasks();
    const check = await screen.findByRole('button', { name: 'Completar Preparar la demo' });
    const release = holdRead('status=completed');

    await user.click(check);
    await waitFor(() => {
      expect(queryClient.isFetching({ queryKey: ['tasks', 'list', 'completed'] })).toBe(1);
    });
    expect(listedTitles()).toEqual(['Preparar la demo']);
    release();

    expect(await findGroup(/^Completadas 1$/)).toBeDefined();
  });
});

test('FR-08 a read that was already on its way does not bring the old status back', async () => {
  serveTasks(tasks);
  const { user, queryClient } = openTasks();
  const detail = await findDetail('Preparar la demo');
  const { untilReleased, release } = holdAnswer();
  const answered = vi.fn();
  api.use(
    http.get(
      TASK,
      async () => {
        await untilReleased;
        answered();
        return HttpResponse.json(demo);
      },
      { once: true },
    ),
  );
  act(() => {
    void queryClient.invalidateQueries({ queryKey: ['tasks', 'detail'] });
  });

  await user.click(screen.getByRole('button', { name: 'Completar Preparar la demo' }));
  await detail.findByRole('button', { name: 'Reabrir tarea' });
  release();
  await waitFor(() => {
    expect(answered).toHaveBeenCalled();
  });
  // Lo que se pide después llega después: para entonces la respuesta vieja ya tuvo su oportunidad.
  await act(async () => queryClient.invalidateQueries({ queryKey: ['tasks', 'summary'] }));

  expect(detail.getByRole('button', { name: 'Reabrir tarea' })).toBeVisible();
});

describe('FR-08 a change that is not saved', () => {
  test('says how the task is, and can be retried from the notice', async () => {
    serveTasks(tasks);
    api.use(http.put(TASK_STATUS, () => HttpResponse.error(), { once: true }));
    const { user } = openTasks();
    await user.click(await screen.findByRole('button', { name: 'Completar Preparar la demo' }));

    await waitFor(() => {
      expect(announced('alert')).toContain('No se guardó. Sigue en curso.');
    });
    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Completaste «Preparar la demo»')).toBeVisible();
    expect(announced('alert')).toBe('');
  });

  test('BR-01 if it changed in another place, everything is brought up to date', async () => {
    const { shelf } = serveTasks(tasks);
    const { user } = openTasks();
    const detail = await findDetail('Preparar la demo');
    shelf.change(demo.id, { status: 'pending', startedAt: null });
    api.use(http.put(TASK_STATUS, () => problem(409, 'TRANSITION_NOT_ALLOWED'), { once: true }));

    await user.click(detail.getByRole('button', { name: 'Completar tarea' }));

    await waitFor(() => {
      expect(announced('alert')).toBe('«Preparar la demo» cambió en otro lugar. Ya la ves al día.');
    });
    expect(detail.getByRole('button', { name: 'Empezar tarea' })).toBeVisible();
    await findGroup(/^Pendientes 2$/);
  });

  test('if it was deleted in another place, it leaves the list and that is said', async () => {
    const { shelf } = serveTasks(tasks);
    const { user } = openTasks();
    const check = await screen.findByRole('button', { name: 'Completar Preparar la demo' });
    shelf.remove(demo.id);

    await user.click(check);

    await waitFor(() => {
      expect(announced('alert')).toBe('«Preparar la demo» ya no existe');
    });
    expect(listedTitles()).toEqual(['Comprar pan']);
    await findDetail('Comprar pan');
    // La fila se fue con el foco: sigue en la que quedó en su lugar.
    expect(screen.getByRole('link', { name: 'Comprar pan' })).toHaveFocus();
  });
});
