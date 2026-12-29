import { screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { expect, test } from 'vitest';
import { api, marisol, problem, sessionOf } from '../../../tests/api.ts';
import { RegisterPage } from '../pages/RegisterPage.tsx';
import { sessionStore } from '../store/session.store.ts';
import { renderPage } from './support/render-page.tsx';

const USERS = '/api/v1/users';
const phrase = 'una frase larga y propia';

const name = () => screen.getByRole('textbox', { name: 'Nombre' });
const email = () => screen.getByRole('textbox', { name: 'Correo' });
const password = () => screen.getByLabelText('Contraseña');
const notice = () =>
  screen
    .getAllByRole('alert')
    .map((region) => region.textContent)
    .join('');

async function register(user: UserEvent, chosen = phrase) {
  await user.type(name(), ` ${marisol.name} `);
  await user.type(email(), marisol.email);
  await user.type(password(), chosen);
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
}

test('FR-01 creates the account and opens its session', async () => {
  let received: unknown;
  api.use(
    http.post(USERS, async ({ request }) => {
      received = await request.json();
      return HttpResponse.json(sessionOf(marisol), { status: 201 });
    }),
  );
  const user = renderPage(RegisterPage);

  await register(user);

  await waitFor(async () => {
    await expect(sessionStore.current()).resolves.toEqual({ status: 'signed-in', user: marisol });
  });
  expect(received).toEqual({ name: marisol.name, email: marisol.email, password: phrase });
});

test('FR-01 each field shows its own error, and the count changes while typing', async () => {
  const user = renderPage(RegisterPage);
  expect(password()).toHaveAccessibleDescription('Usa 12 caracteres o más.');

  await user.type(password(), 'siete77');
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

  await waitFor(() => {
    expect(name()).toHaveFocus();
  });
  expect(name()).toHaveAccessibleDescription('Escribe tu nombre.');
  expect(email()).toHaveAccessibleDescription('Escribe el correo completo, como nombre@empresa.com.');
  expect(password()).toHaveAccessibleDescription('Le faltan 5 caracteres: usa 12 o más.');

  await user.type(password(), '8901');
  expect(password()).toHaveAccessibleDescription('Le falta 1 carácter: usa 12 o más.');

  await user.type(password(), '2');
  expect(password()).toHaveAccessibleDescription('Usa 12 caracteres o más.');
});

test('FR-01 what only the API can know appears in its field', async () => {
  const errors = [
    { field: 'password', code: 'PASSWORD_TOO_COMMON' },
    { field: 'email', code: 'EMAIL_INVALID' },
  ];
  api.use(http.post(USERS, () => problem(422, 'VALIDATION_FAILED', { errors })));
  const user = renderPage(RegisterPage);

  await register(user, 'contraseña123');

  await waitFor(() => {
    expect(email()).toHaveFocus();
  });
  expect(password()).toHaveAccessibleDescription(
    'Esa contraseña es muy conocida. Prueba con una frase que solo tú sepas.',
  );
  expect(notice()).toBe('');
});

test.each([
  [409, 'EMAIL_ALREADY_REGISTERED', 'No se pudo crear la cuenta con esos datos. Si ya tienes una, ingresa.'],
  [422, 'VALIDATION_FAILED', 'Algo falló de nuestro lado.'],
])('FR-01 a %i %s keeps what was written', async (status, code, text) => {
  api.use(http.post(USERS, () => problem(status, code)));
  const user = renderPage(RegisterPage);

  await register(user);

  await waitFor(() => {
    expect(notice()).toContain(text);
  });
  expect(email()).toHaveValue(marisol.email);
  expect(password()).toHaveValue(phrase);
});
