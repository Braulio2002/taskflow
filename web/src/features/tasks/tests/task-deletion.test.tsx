import { act, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { describe, expect, test } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { showOnPhone } from '../../../tests/browser.ts';
import { serveTasks, storedTask, TASK } from '../../../tests/tasks-api.ts';
import { findDetail, findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const demo = storedTask(1, 'in_progress', { title: 'Preparar la demo' });
const bread = storedTask(2, 'pending', { title: 'Comprar pan' });
const tasks = [demo, bread];

const dialog = () => screen.getByRole('alertdialog', { name: '¿Eliminar esta tarea?' });
const button = (name: string) => within(dialog()).getByRole('button', { name });

async function askToDelete(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Eliminar' }));
  return dialog();
}

describe('FR-10 asks before deleting', () => {
  test('naming the task, and starting on the option that keeps it', async () => {
    serveTasks(tasks);
    const { user } = openTasks();

    expect(await askToDelete(user)).toHaveAccessibleDescription(
      '«Preparar la demo» dejará de verse y de contar en los reportes. No se puede deshacer.',
    );
    expect(button('Conservar tarea')).toHaveFocus();
  });

  test('keeping it deletes nothing and goes back to the button', async () => {
    const { received } = serveTasks(tasks);
    const { user } = openTasks();
    await askToDelete(user);

    await user.keyboard('{Enter}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveFocus();
    expect(received).toEqual([]);
  });

  test('NFR-06 Escape closes it', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    const asked = await askToDelete(user);

    // Con Escape el navegador envía `cancel`, que jsdom no conoce.
    asked.dispatchEvent(new Event('cancel', { cancelable: true }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveFocus();
  });
});

test('FR-10 keeping it goes back to the button too in Safari, where a click does not give it the focus', async () => {
  serveTasks(tasks);
  const { user } = openTasks();
  const opener = await screen.findByRole('button', { name: 'Eliminar' });
  act(() => {
    // Al pulsarlo, Safari suelta el foco de donde estaba y no se lo da a nadie.
    opener.focus();
    opener.blur();
    opener.click();
  });

  await user.click(button('Conservar tarea'));

  expect(opener).toHaveFocus();
});

test('FR-11 going back to the address of a deleted task does not show another one under it', async () => {
  serveTasks([...tasks, storedTask(3, 'pending', { title: 'Pagar la luz' })]);
  const { user, address, goBack } = openTasks();
  await findDetail('Preparar la demo');
  for (const title of ['Comprar pan', 'Pagar la luz', 'Comprar pan']) {
    await user.click(screen.getByRole('link', { name: title }));
    await findDetail(title);
  }
  await askToDelete(user);
  await user.click(button('Eliminar tarea'));
  await screen.findByText('Eliminaste «Comprar pan»');
  expect(address()).toBe('/tasks');

  await goBack();
  await goBack();

  expect(address()).toBe('/tasks');
  await findDetail('Pagar la luz');
});

describe('FR-10 deleting', () => {
  test('takes the task away, and the next one is shown', async () => {
    const { received } = serveTasks(tasks);
    const { user } = openTasks();
    await askToDelete(user);

    await user.click(button('Eliminar tarea'));

    expect(await screen.findByText('Eliminaste «Preparar la demo»')).toBeVisible();
    expect(received).toMatchObject([{ method: 'DELETE' }]);
    expect(listedTitles()).toEqual(['Comprar pan']);
    const detail = await findDetail('Comprar pan');
    expect(detail.getByText('0 de 1 completadas')).toBeVisible();
    expect(document.body).not.toHaveFocus();
  });

  test('says that it is deleting, and meanwhile it cannot be closed nor sent again', async () => {
    serveTasks(tasks);
    const { untilReleased, release } = holdAnswer();
    let sent = 0;
    api.use(
      http.delete(TASK, async () => {
        sent += 1;
        await untilReleased;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = openTasks();
    const asked = await askToDelete(user);

    await user.dblClick(button('Eliminar tarea'));
    expect(button('Eliminando')).toHaveAttribute('aria-disabled', 'true');
    await user.click(button('Conservar tarea'));
    asked.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog()).toBeVisible();
    release();

    expect(await screen.findByText('Eliminaste «Preparar la demo»')).toBeVisible();
    expect(sent).toBe(1);
  });
});

describe('FR-10 what is seen after the dialog closes', () => {
  test('if the browser closes the dialog on its own, the page knows', async () => {
    serveTasks(tasks);
    const { user } = openTasks();
    const asked = await askToDelete(user);
    if (!(asked instanceof HTMLDialogElement)) throw new Error('It should be a dialog');

    asked.close();
    asked.dispatchEvent(new Event('close'));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(await askToDelete(user)).toBeVisible();
  });

  test('on a phone it goes back to the list', async () => {
    showOnPhone();
    serveTasks(tasks);
    const { user, address } = openTasks(`/tasks/${demo.id}`);
    await askToDelete(user);

    await user.click(button('Eliminar tarea'));

    await findGroup(/^Pendientes 1$/);
    expect(address()).toBe('/tasks');
    expect(announced('status')).toBe('Eliminaste «Preparar la demo»');
  });

  test('the last one leaves the invitation to write another', async () => {
    serveTasks([demo]);
    const { user } = openTasks();
    await askToDelete(user);

    await user.click(button('Eliminar tarea'));

    expect(await screen.findByRole('heading', { name: 'Escribe tu primera tarea' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});

describe('FR-10 a deletion that fails', () => {
  test('closes the dialog, and the notice lets retry', async () => {
    serveTasks(tasks);
    api.use(http.delete(TASK, () => problem(503, 'SERVICE_UNAVAILABLE'), { once: true }));
    const { user } = openTasks();
    await askToDelete(user);
    await user.click(button('Eliminar tarea'));

    await waitFor(() => {
      expect(announced('alert')).toContain('No se eliminó la tarea.');
    });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Eliminaste «Preparar la demo»')).toBeVisible();
    expect(listedTitles()).toEqual(['Comprar pan']);
  });

  test('if the answer was lost, retrying finds nothing and ends well', async () => {
    const { shelf } = serveTasks(tasks);
    api.use(
      http.delete(
        TASK,
        () => {
          shelf.remove(demo.id);
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const { user } = openTasks();
    await askToDelete(user);
    await user.click(button('Eliminar tarea'));

    await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Eliminaste «Preparar la demo»')).toBeVisible();
    expect(announced('alert')).toBe('');
  });
});
