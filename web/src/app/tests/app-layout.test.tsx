import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, test } from 'vitest';
import { sessionStore } from '../../features/accounts/index.ts';
import { announced } from '../../tests/announced.ts';
import { api, marisol, sessionOf } from '../../tests/api.ts';
import { AppLayout } from '../layouts/AppLayout.tsx';

const CURRENT = '/api/v1/sessions/current';

/** La ventana sola, sin quien lleva al ingreso: es lo que se ve mientras esa página termina de bajar. */
async function openMenu() {
  sessionStore.open(sessionOf(marisol));
  const router = createMemoryRouter([{ path: '/', loader: () => marisol, Component: AppLayout }]);
  render(<RouterProvider router={router} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Cuenta de Marisol Quispe/ }));
  return user;
}

const untilClosed = () =>
  waitFor(async () => {
    await expect(sessionStore.current()).resolves.toMatchObject({ status: 'signed-out' });
  });

test('FR-04 signing out says so until the next page appears', async () => {
  api.use(http.delete(CURRENT, () => new HttpResponse(null, { status: 204 })));
  const user = await openMenu();
  expect(announced('status')).toBe('');

  await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

  await untilClosed();
  expect(announced('status')).toBe('Cerrando sesión');
  expect(screen.getByRole('button', { name: 'Cerrando sesión' })).toHaveAttribute('aria-disabled', 'true');
});

test('FR-04 a retry that worked does not say that it failed', async () => {
  api.use(
    http.delete(CURRENT, () => HttpResponse.error(), { once: true }),
    http.delete(CURRENT, () => new HttpResponse(null, { status: 204 })),
  );
  const user = await openMenu();
  await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

  await user.click(await screen.findByRole('button', { name: 'Reintentar' }));

  await untilClosed();
  expect(screen.queryByText('No se cerró tu sesión.')).not.toBeInTheDocument();
});
