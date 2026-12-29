import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test } from 'vitest';
import { api, holdAnswer } from '../../../tests/api.ts';
import { serveTasks, storedTask, taskId, TASKS } from '../../../tests/tasks-api.ts';
import { findDetail, openTasks } from './support/open-tasks.tsx';

const demo = storedTask(1, 'in_progress', { title: 'Preparar la demo' });
const light = storedTask(2, 'pending', { title: 'Pagar la luz' });

const editedTitle = () => screen.getByRole('textbox', { name: 'Título' });
const findCreated = () => screen.findByText('Creaste «Comprar pan»');

async function create(user: UserEvent) {
  await user.type(screen.getByRole('textbox', { name: 'Nueva tarea' }), 'Comprar pan{Enter}');
}

async function choose(user: UserEvent, title: string) {
  await user.click(screen.getByRole('link', { name: title }));
  await findDetail(title);
}

async function startEditing(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Editar' }));
  await user.type(editedTitle(), ' del jueves');
}

/** La API tarda en crear la tarea, y mientras tanto se puede hacer otra cosa. */
function holdCreation(): () => void {
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.post(TASKS, async () => {
      await untilReleased;
      return HttpResponse.json(storedTask(3, 'pending', { title: 'Comprar pan' }), { status: 201 });
    }),
  );
  return release;
}

beforeEach(() => {
  serveTasks([demo, light]);
});

describe('FR-05 creating a task does not take away what the person is doing', () => {
  test('what is being written in the editor stays', async () => {
    const { user, address } = openTasks();
    await findDetail('Preparar la demo');
    await startEditing(user);

    await create(user);
    await findCreated();

    expect(address()).toBe(`/tasks/${taskId(1)}`);
    expect(editedTitle()).toHaveValue('Preparar la demo del jueves');
  });

  test('also in the editor of another task, opened while it was being created', async () => {
    const release = holdCreation();
    const { user, address } = openTasks();
    await findDetail('Preparar la demo');
    await create(user);
    await choose(user, 'Pagar la luz');
    await startEditing(user);

    release();
    await findCreated();

    expect(address()).toBe(`/tasks/${taskId(2)}`);
    expect(editedTitle()).toHaveValue('Pagar la luz del jueves');
  });

  test('the question before deleting stays open', async () => {
    const release = holdCreation();
    const { user, address } = openTasks();
    await findDetail('Preparar la demo');
    await create(user);
    await user.click(screen.getByRole('button', { name: 'Eliminar' }));

    release();
    await findCreated();

    expect(address()).toBe('/tasks');
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(/^«Preparar la demo»/);
  });
});

describe('FR-05 the task that is seen after creating another', () => {
  test('who already went to see another task goes on there', async () => {
    const release = holdCreation();
    const { user, address } = openTasks();
    await findDetail('Preparar la demo');
    await create(user);
    await choose(user, 'Pagar la luz');

    release();
    await findCreated();

    expect(address()).toBe(`/tasks/${taskId(2)}`);
  });

  test('after closing the editor, the next one that is created is shown', async () => {
    const { user } = openTasks();
    await findDetail('Preparar la demo');
    await startEditing(user);
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await create(user);

    expect(await findDetail('Comprar pan')).toBeDefined();
  });
});
