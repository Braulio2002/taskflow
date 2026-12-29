import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { beforeEach, expect, test } from 'vitest';
import { api, marisol, sessionOf } from '../../tests/api.ts';
import { openApp } from './support/render-app.tsx';

const tasksPage = () => screen.findByRole('heading', { name: 'Escribe tu primera tarea' });

beforeEach(() => {
  localStorage.setItem('taskflow.session', marisol.id);
  api.use(http.post('/api/v1/sessions/current/tokens', () => HttpResponse.json(sessionOf(marisol))));
});

test('the address without a page opens the tasks', async () => {
  const { address } = openApp('/');

  await tasksPage();
  expect(address()).toBe('/tasks');
  expect(document.title).toBe('Tareas | TaskFlow');
});

test('an address that does not exist says so, with a way out', async () => {
  const { user, address } = openApp('/tasks/something/else');
  expect(await screen.findByRole('heading', { level: 1, name: 'Esta página no existe' })).toBeVisible();

  await user.click(screen.getByRole('link', { name: 'Ir a mis tareas' }));

  await tasksPage();
  expect(address()).toBe('/tasks');
});
