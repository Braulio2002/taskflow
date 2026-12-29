import { act, screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http } from 'msw/http';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { serveTasks, storedTask, SUMMARY, TASK, TASK_STATUS } from '../../../tests/tasks-api.ts';
import { findDetail, openTasks } from './support/open-tasks.tsx';

const demo = storedTask(1, 'in_progress', { title: 'Preparar la demo' });
const bread = storedTask(2, 'pending', { title: 'Comprar pan' });

const OLD_LIST = 'No se pudo poner al día la lista.';
const LOST_EDIT = 'No se guardaron los cambios de «Preparar la demo».';

const fail = () => problem(500, 'INTERNAL_ERROR');
const press = async (user: UserEvent, name: string) => user.click(await screen.findByRole('button', { name }));
const complete = async (user: UserEvent) => press(user, 'Completar tarea');

async function remove(user: UserEvent) {
  await press(user, 'Eliminar');
  await press(user, 'Eliminar tarea');
}

/** Guarda y, antes de que la API conteste que no, elige otra tarea: el formulario ya no está para decirlo. */
async function loseAnEdit(user: UserEvent) {
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.patch(
      TASK,
      async () => {
        await untilReleased;
        return fail();
      },
      { once: true },
    ),
  );
  await press(user, 'Editar');
  await press(user, 'Guardar cambios');
  await user.click(screen.getByRole('link', { name: 'Comprar pan' }));
  release();
}

async function openWithOldList() {
  const opened = openTasks();
  await findDetail('Preparar la demo');
  api.use(http.get(SUMMARY, fail));
  await act(async () => opened.queryClient.invalidateQueries({ queryKey: ['tasks', 'summary'] }));
  await screen.findByText(OLD_LIST);
  return opened;
}

const letPass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  serveTasks([demo, bread]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FR-18 what failed is said before a list that is old', () => {
  test.each([
    ['a change of status', http.put(TASK_STATUS, fail), complete, 'No se guardó. Sigue en curso.'],
    ['a deletion', http.delete(TASK, fail), remove, 'No se eliminó la tarea.'],
    ['an edit that was left behind', http.patch(TASK, fail), loseAnEdit, LOST_EDIT],
    [
      'a task that no longer exists',
      http.put(TASK_STATUS, () => problem(404, 'TASK_NOT_FOUND')),
      complete,
      '«Preparar la demo» ya no existe',
    ],
    [
      'a task that changed in another place',
      http.put(TASK_STATUS, () => problem(409, 'TRANSITION_NOT_ALLOWED')),
      complete,
      '«Preparar la demo» cambió en otro lugar. Ya la ves al día.',
    ],
  ])('%s', async (_case, answer, attempt, text) => {
    const { user } = await openWithOldList();
    api.use(answer);

    await attempt(user);

    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.queryByText(OLD_LIST)).not.toBeInTheDocument();
  });
});

describe('FR-09 an edit that was lost', () => {
  test('is said until the person closes it, because nothing else tells it', async () => {
    const { user } = openTasks();
    await findDetail('Preparar la demo');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await loseAnEdit(user);
    await screen.findByText(LOST_EDIT);

    letPass(60_000);

    expect(screen.getByText(LOST_EDIT)).toBeVisible();
  });

  test('closing it shows the notice that was waiting, and the focus goes to the title', async () => {
    const { user } = await openWithOldList();
    await loseAnEdit(user);
    const close = await screen.findByRole('button', { name: 'Cerrar' });

    close.focus();
    await user.keyboard('{Enter}');

    expect(await screen.findByText(OLD_LIST)).toBeVisible();
    expect(screen.queryByText(LOST_EDIT)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  test('is still said after another change', async () => {
    const { user } = openTasks();
    await findDetail('Preparar la demo');
    await loseAnEdit(user);
    await screen.findByText(LOST_EDIT);

    await press(user, 'Empezar tarea');
    await screen.findByRole('button', { name: 'Completar tarea' });

    expect(screen.getByText(LOST_EDIT)).toBeVisible();
  });
});

describe('FR-09 how long a lost edit is said', () => {
  test('is said again when the notice of another failure goes away', async () => {
    const { user } = openTasks();
    await findDetail('Preparar la demo');
    await loseAnEdit(user);
    await screen.findByText(LOST_EDIT);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    api.use(http.put(TASK_STATUS, fail));
    await press(user, 'Empezar tarea');
    await screen.findByText('No se guardó. Sigue pendiente.');

    await user.click(screen.getByRole('heading', { level: 1 }));
    letPass(10_000);

    expect(screen.getByText(LOST_EDIT)).toBeVisible();
  });

  test('is not said any more once that task was saved', async () => {
    const { user } = openTasks();
    await findDetail('Preparar la demo');
    await loseAnEdit(user);
    await screen.findByText(LOST_EDIT);

    await user.click(screen.getByRole('link', { name: 'Preparar la demo' }));
    await press(user, 'Editar');
    await press(user, 'Guardar cambios');

    await waitFor(() => {
      expect(announced('status')).toBe('Cambios guardados');
    });
    expect(screen.queryByText(LOST_EDIT)).not.toBeInTheDocument();
  });
});

test('FR-05 each notice has its own ten seconds, even if the one before says the same', async () => {
  const { user } = openTasks();
  await findDetail('Preparar la demo');
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const field = screen.getByRole('textbox', { name: 'Nueva tarea' });
  await user.type(field, 'Uno{Enter}');
  await screen.findByText('Creaste «Uno»');
  letPass(9000);

  await user.type(field, 'Dos{Enter}');
  await screen.findByText('Creaste «Dos»');
  letPass(2000);

  expect(screen.getByText('Creaste «Dos»')).toBeVisible();
});
