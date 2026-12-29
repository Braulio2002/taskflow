import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../tests/announced.ts';
import { api, holdAnswer, marisol, problem, sessionOf } from '../../tests/api.ts';
import { serveTasks, storedTask, TASK_STATUS, taskId } from '../../tests/tasks-api.ts';
import { openApp } from './support/render-app.tsx';

const MARKER = 'taskflow.session';
const RENEWAL = '/api/v1/sessions/current/tokens';
const CURRENT = '/api/v1/sessions/current';
const joaquin = { ...marisol, id: '019a5b1e-0000-7e8f-9a0b-1c2d3e4f5a6b', name: 'Joaquín Ríos' };

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const tasksPage = () => screen.findByRole('heading', { name: 'Escribe tu primera tarea' });
beforeEach(() => {
  serveTasks([]);
});

const accountOf = (name: string) => screen.findByRole('button', { name: new RegExp(`Cuenta de ${name}`) });

/** En otra pestaña del mismo navegador ingresa esa persona. */
function signInFromAnotherTab(person: typeof marisol): void {
  api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(person))));
  localStorage.setItem(MARKER, person.id);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: MARKER }));
  });
}

test('FR-04 asks for the account first, and then goes to the page that was wanted', async () => {
  api.use(http.post('/api/v1/sessions', () => HttpResponse.json(sessionOf(marisol), { status: 201 })));
  const { user, address } = openApp('/tasks?search=factura');
  await heading('Ingresa a tu cuenta');
  expect(address()).toBe('/sign-in?returnTo=%2Ftasks%3Fsearch%3Dfactura');

  await user.type(screen.getByRole('textbox', { name: 'Correo' }), marisol.email);
  await user.type(screen.getByLabelText('Contraseña'), 'una frase larga y propia{Enter}');

  await tasksPage();
  expect(address()).toBe('/tasks?search=factura');
  expect(document.title).toBe('Tareas | TaskFlow');
});

test('FR-02 what was sent to sign in is not kept in memory, because it has the password', async () => {
  const clear = vi.spyOn(QueryClient.prototype, 'clear');
  api.use(http.post('/api/v1/sessions', () => HttpResponse.json(sessionOf(marisol), { status: 201 })));
  const { user } = openApp('/sign-in');
  await heading('Ingresa a tu cuenta');

  await user.type(screen.getByRole('textbox', { name: 'Correo' }), marisol.email);
  await user.type(screen.getByLabelText('Contraseña'), 'una frase larga y propia{Enter}');
  await tasksPage();

  expect((clear.mock.contexts as QueryClient[]).map((client) => client.getMutationCache().getAll())).toEqual([[]]);
});

test('FR-04 going back does not return to a page that sends here again', async () => {
  api.use(http.post('/api/v1/sessions', () => HttpResponse.json(sessionOf(marisol), { status: 201 })));
  const { user, address, goBack } = openApp('/tasks', ['/register']);
  await heading('Ingresa a tu cuenta');
  await user.type(screen.getByRole('textbox', { name: 'Correo' }), marisol.email);
  await user.type(screen.getByLabelText('Contraseña'), 'una frase larga y propia{Enter}');
  await tasksPage();

  await user.click(screen.getByRole('button', { name: /Cuenta de/ }));
  api.use(http.delete(CURRENT, () => new HttpResponse(null, { status: 204 })));
  await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  await heading('Ingresa a tu cuenta');
  await goBack();

  await heading('Crea tu cuenta');
  expect(address()).toBe('/register');
});

test('FR-04 a link that comes from outside cannot send anyone out of TaskFlow', async () => {
  localStorage.setItem(MARKER, marisol.id);
  api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))));

  const { address } = openApp('/sign-in?returnTo=%2F%2Fevil.example');

  await tasksPage();
  expect(address()).toBe('/tasks');
});

test('FR-04 a session that ended takes to the sign in, and says so', async () => {
  localStorage.setItem(MARKER, marisol.id);
  api.use(http.post(RENEWAL, () => problem(401, 'SESSION_ENDED')));

  const { address } = openApp('/tasks');

  expect(await screen.findByText('Tu sesión venció. Ingresa otra vez para seguir donde estabas.')).toBeVisible();
  expect(address()).toBe('/sign-in?expired=true&returnTo=%2Ftasks');
});

test('FR-18 while the session is checked, it says that TaskFlow is opening', async () => {
  localStorage.setItem(MARKER, marisol.id);
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.post(RENEWAL, async () => {
      await untilReleased;
      return HttpResponse.json(sessionOf(marisol));
    }),
  );

  openApp('/tasks');

  await waitFor(() => {
    expect(announced('status')).toBe('Abriendo TaskFlow');
  });
  release();
  await tasksPage();
});

test('FR-18 a failure of the server shows a code to report it', async () => {
  localStorage.setItem(MARKER, marisol.id);
  api.use(http.post(RENEWAL, () => problem(500, 'INTERNAL_ERROR')));

  openApp('/tasks');

  // El lector lo dice al recibir el foco, y una sola vez.
  const title = await heading('No se pudo abrir esta página');
  await waitFor(() => {
    expect(title).toHaveFocus();
  });
  expect(title).toHaveAccessibleDescription(/^Algo falló de nuestro lado/);
  expect(announced('alert')).toBe('');
  expect(screen.getByText('Código del error: 7F3A-91C2')).toBeVisible();
});

test('FR-04 without connection the session stays open, and it can be tried again', async () => {
  localStorage.setItem(MARKER, marisol.id);
  api.use(
    http.post(RENEWAL, () => HttpResponse.error(), { once: true }),
    http.post(RENEWAL, () => HttpResponse.error(), { once: true }),
    http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))),
  );
  const { user } = openApp('/tasks');
  await heading('No se pudo abrir esta página');
  expect(screen.getByText(/^No hay conexión con TaskFlow/)).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Volver a cargar' }));
  // Falló por lo mismo y en la pantalla no cambió nada: el lector lo dice aparte.
  await waitFor(() => {
    expect(announced('status')).toBe('La página sigue sin abrirse.');
  });
  await user.click(screen.getByRole('button', { name: 'Volver a cargar' }));

  await tasksPage();
});

function openTheSession(): void {
  beforeEach(() => {
    localStorage.setItem(MARKER, marisol.id);
    api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))));
  });
}

describe('with the session open', () => {
  openTheSession();

  test('FR-04 reloading does not ask to sign in again', async () => {
    const { address } = openApp('/');

    await accountOf('Marisol Quispe');
    expect(address()).toBe('/tasks');
    expect(screen.getByRole('link', { name: 'Tareas' })).toHaveAttribute('aria-current', 'page');
  });

  test('FR-04 signing out forgets the person', async () => {
    api.use(http.delete(CURRENT, () => new HttpResponse(null, { status: 204 })));
    const { user, address } = openApp('/tasks');

    await user.click(await accountOf('Marisol Quispe'));
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    const title = await heading('Ingresa a tu cuenta');
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    expect(address()).toBe('/sign-in');
    expect(localStorage.getItem(MARKER)).toBeNull();
  });
});

describe('with the session open, if the API does not close it', () => {
  openTheSession();

  test('FR-04 if the API does not close it, the session is still open and that is said', async () => {
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.delete(CURRENT, () => HttpResponse.error(), { once: true }),
      http.delete(
        CURRENT,
        async () => {
          await untilReleased;
          return HttpResponse.error();
        },
        { once: true },
      ),
      http.delete(CURRENT, () => new HttpResponse(null, { status: 204 })),
    );
    const { user, address } = openApp('/tasks');
    await user.click(await accountOf('Marisol Quispe'));
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByText('No se cerró tu sesión.')).toBeVisible();
    expect(address()).toBe('/tasks');
    const retry = screen.getByRole('button', { name: 'Reintentar' });
    await user.click(retry);
    // Mientras tanto el aviso sigue ahí y lo cuenta: si desapareciera, se perdería el foco.
    expect(await screen.findByText('Cerrando sesión')).toBeVisible();
    expect(retry).toHaveFocus();
    release();
    expect(await screen.findByText('No se cerró tu sesión.')).toBeVisible();
    await user.click(retry);

    await heading('Ingresa a tu cuenta');
  });
});

describe('with another person in another tab', () => {
  openTheSession();

  test('FR-04 if another person signs in from another tab, this one changes too', async () => {
    openApp('/tasks');
    await accountOf('Marisol Quispe');

    signInFromAnotherTab(joaquin);

    await accountOf('Joaquín Ríos');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Cuenta de Marisol Quispe/ })).not.toBeInTheDocument();
    });
  });

  test('FR-04 and nothing of the person before is left: neither a draft nor the task that was seen', async () => {
    serveTasks([storedTask(1, 'pending', { title: 'De Marisol' })]);
    const { user } = openApp('/tasks');
    await screen.findByRole('heading', { level: 2, name: 'De Marisol' });
    await user.type(screen.getByRole('textbox', { name: 'Nueva tarea' }), 'Un borrador privado');
    serveTasks([storedTask(2, 'pending', { title: 'De Joaquín' })]);

    signInFromAnotherTab(joaquin);

    expect(await screen.findByRole('heading', { level: 2, name: 'De Joaquín' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Nueva tarea' })).toHaveValue('');
  });

  test('FR-04 nor the notice that theirs was not closed, whose button would close the new one', async () => {
    api.use(http.delete(CURRENT, () => HttpResponse.error()));
    const { user } = openApp('/tasks');
    await user.click(await accountOf('Marisol Quispe'));
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByText('No se cerró tu sesión.');

    signInFromAnotherTab(joaquin);

    await accountOf('Joaquín Ríos');
    expect(screen.queryByText('No se cerró tu sesión.')).not.toBeInTheDocument();
  });
});

describe('with another person in another tab, and a change on its way', () => {
  openTheSession();

  test('FR-04 nor a change of theirs that was on its way, in the address of that same task', async () => {
    const stored = vi.spyOn(QueryClient.prototype, 'setQueryData');
    serveTasks([storedTask(1, 'pending', { title: 'De Marisol' })]);
    const { untilReleased, release } = holdAnswer();
    const sent = vi.fn();
    api.use(
      http.put(TASK_STATUS, async () => {
        sent();
        await untilReleased;
        return HttpResponse.json(storedTask(1, 'in_progress', { title: 'De Marisol', version: 2 }));
      }),
    );
    const { user } = openApp(`/tasks/${taskId(1)}`);
    await user.click(await screen.findByRole('button', { name: 'Empezar tarea' }));
    await waitFor(() => {
      expect(sent).toHaveBeenCalled();
    });
    serveTasks([]);
    signInFromAnotherTab(joaquin);
    await accountOf('Joaquín Ríos');
    await heading('Esta página no existe');

    release();
    await waitFor(() => {
      expect(stored).toHaveBeenCalled();
    });

    expect(await heading('Esta página no existe')).toBeVisible();
    expect(screen.queryByText('De Marisol')).not.toBeInTheDocument();
  });
});

describe('with the session open in several tabs', () => {
  openTheSession();

  test('FR-04 if the same person signs in again from another tab, this one goes on working', async () => {
    serveTasks([storedTask(1, 'pending')]);
    const { user } = openApp('/tasks');
    await screen.findByRole('heading', { level: 2, name: 'Tarea 1' });

    signInFromAnotherTab(marisol);
    await user.click(screen.getByRole('button', { name: 'Empezar tarea' }));

    expect(await screen.findByRole('button', { name: 'Completar tarea' })).toBeVisible();
  });

  test('FR-04 if the session expired in another tab, this one keeps its page', async () => {
    const { address } = openApp('/tasks?search=factura');
    await accountOf('Marisol Quispe');

    localStorage.setItem(MARKER, 'expired');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: MARKER }));
    });

    expect(await screen.findByText('Tu sesión venció. Ingresa otra vez para seguir donde estabas.')).toBeVisible();
    expect(address()).toBe('/sign-in?expired=true&returnTo=%2Ftasks%3Fsearch%3Dfactura');
  });
});
