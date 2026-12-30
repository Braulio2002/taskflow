import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { NOW, pageOf, serveTasks, storedTask, TASKS } from '../../../tests/tasks-api.ts';
import { findDetail, findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const invoice = storedTask(1, 'pending', { title: 'Enviar la factura' });
const paidInvoice = storedTask(2, 'completed', { title: 'Pagar la factura de luz' });
const bread = storedTask(3, 'in_progress', { title: 'Comprar pan' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  serveTasks([bread, invoice, paidInvoice]);
});

afterEach(() => {
  vi.useRealTimers();
});

const field = () => screen.getByRole('searchbox', { name: 'Texto que buscas' });

async function searchFor(user: UserEvent, text: string) {
  await user.click(await screen.findByRole('button', { name: 'Buscar una tarea' }));
  await user.type(field(), text);
}

test('FR-06 finds tasks of the three groups, and shows them all', async () => {
  const { user, address } = openTasks();

  await searchFor(user, 'factura');

  await waitFor(() => {
    expect(listedTitles()).toEqual(['Enviar la factura', 'Pagar la factura de luz']);
  });
  expect(address()).toBe('/tasks?search=factura');
  expect(announced('status')).toBe('Tareas con «factura»: 2');
});

test('FR-06 the figures next to the list are still the ones of all the tasks', async () => {
  const { user } = openTasks();
  await findDetail('Comprar pan');

  await searchFor(user, 'factura');
  await waitFor(() => {
    expect(listedTitles()).toEqual(['Enviar la factura', 'Pagar la factura de luz']);
  });

  const detail = await findDetail('Comprar pan');
  expect(detail.getByText('1 de 3 completadas')).toBeVisible();
});

test('FR-06 a link with a search opens it with its results', async () => {
  openTasks('/tasks?search=factura');

  await findGroup(/^Pendientes 1$/);

  expect(field()).toHaveValue('factura');
  // Quien llega por un enlace empieza por el principio de la página, y no dentro del campo.
  expect(field()).not.toHaveFocus();
});

test('NFR-06 opening it takes the focus to the field, and closing it gives it back', async () => {
  const { user, address } = openTasks();
  await searchFor(user, 'factura');
  expect(field()).toHaveFocus();
  await waitFor(() => {
    expect(address()).toBe('/tasks?search=factura');
  });

  await user.click(screen.getByRole('button', { name: 'Cerrar la búsqueda' }));

  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Buscar una tarea' })).toHaveFocus();
  });
  expect(address()).toBe('/tasks');
  await findGroup(/^En curso 1$/);
});

test('FR-06 writing does not search each letter nor leave steps to go back through', async () => {
  const searched: (string | null)[] = [];
  api.use(
    http.get(TASKS, ({ request }) => {
      searched.push(new URL(request.url).searchParams.get('search'));
      return undefined;
    }),
  );
  const { user, address, goBack } = openTasks('/tasks', ['/tasks?status=pending']);
  await searchFor(user, 'factura');
  await waitFor(() => {
    expect(listedTitles()).toEqual(['Enviar la factura', 'Pagar la factura de luz']);
  });

  await goBack();

  expect(address()).toBe('/tasks?status=pending');
  expect(new Set(searched)).toEqual(new Set([null, 'factura']));
});

test('FR-06 going back brings back the search that was there, and writing goes on from it', async () => {
  const { user, address, goBack } = openTasks('/tasks?search=pa');
  await user.click(await screen.findByRole('link', { name: 'Comprar pan' }));
  await user.type(field(), 'n');
  await waitFor(() => {
    expect(listedTitles()).toEqual(['Comprar pan']);
  });

  await goBack();

  expect(address()).toBe('/tasks?search=pa');
  expect(field()).toHaveValue('pa');
  await user.type(field(), 'gar');
  await waitFor(() => {
    expect(address()).toBe('/tasks?search=pagar');
  });
});

test('FR-06 what is written while the address changes is not replaced', async () => {
  const { user, address } = openTasks();
  await user.click(await screen.findByRole('button', { name: 'Buscar una tarea' }));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const pause = () => {
    vi.advanceTimersByTime(300);
  };
  fireEvent.input(field(), { target: { value: 'fac' } });

  // La dirección cambia y, antes de que la página se dibuje con ella, se escribe algo más.
  act(() => {
    pause();
    fireEvent.input(field(), { target: { value: 'factura' } });
  });

  expect(address()).toBe('/tasks?search=fac');
  expect(field()).toHaveValue('factura');
  act(pause);
  expect(address()).toBe('/tasks?search=factura');
});

test('FR-06 while the results arrive, what was there stays and it says that it is loading', async () => {
  const { user } = openTasks();
  await findGroup(/^En curso 1$/);
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.get(TASKS, async () => {
      await untilReleased;
      return HttpResponse.json(pageOf([]));
    }),
  );

  await searchFor(user, 'factura');
  await waitFor(() => {
    expect(field().previousElementSibling).toHaveClass('spin');
  });

  expect(listedTitles()).toEqual(['Comprar pan', 'Enviar la factura']);
  release();
  await waitFor(() => {
    expect(field().previousElementSibling).not.toHaveClass('spin');
  });
});

test('FR-18 without results it says so, and lets start again', async () => {
  const { user, address } = openTasks();
  await searchFor(user, 'zapatos');

  expect(await screen.findByRole('heading', { name: 'No hay tareas con «zapatos»' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Borrar la búsqueda' }));

  await findGroup(/^En curso 1$/);
  expect(address()).toBe('/tasks');
});

test('FR-18 a search that fails can be repeated without writing it again', async () => {
  const { user, queryClient } = openTasks();
  await findGroup(/^En curso 1$/);
  api.use(
    http.get(TASKS, ({ request }) =>
      new URL(request.url).searchParams.has('search') ? problem(503, 'SERVICE_UNAVAILABLE') : undefined,
    ),
  );
  await searchFor(user, 'factura');
  await screen.findByRole('heading', { name: 'No se pudieron cargar tus tareas' });
  expect(field()).toHaveValue('factura');
  // Lo dice con la primera que falla. Las demás fallarían después de volver a cargar.
  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
  serveTasks([bread, invoice, paidInvoice]);

  await user.click(screen.getByRole('button', { name: 'Volver a cargar' }));

  await findGroup(/^Pendientes 1$/);
});

test('FR-06 a text without anything to search shows the usual list', async () => {
  const { user } = openTasks();

  await searchFor(user, '   ');

  await findGroup(/^En curso 1$/);
  expect(listedTitles()).toEqual(['Comprar pan', 'Enviar la factura']);
});
