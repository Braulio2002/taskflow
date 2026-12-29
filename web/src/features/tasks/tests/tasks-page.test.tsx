import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, test, vi } from 'vitest';
import { TasksPage } from '../pages/TasksPage.tsx';
import { formatDay } from '../utils/format-day.ts';

test.each([
  [new Date(2026, 11, 28), 'Lunes 28 de diciembre'],
  [new Date(2026, 8, 2, 23, 59), 'Miércoles 2 de setiembre'],
])('writes the day the way it is said in Peru', (date, text) => {
  expect(formatDay(date)).toBe(text);
});

test('the title is the day, and the tab says which page it is', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 9), toFake: ['Date'] });

  render(<RouterProvider router={createMemoryRouter([{ path: '/', Component: TasksPage }])} />);
  vi.useRealTimers();

  expect(screen.getByRole('heading', { level: 1, name: 'Lunes 28 de diciembre' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 2, name: 'Escribe tu primera tarea' })).toBeVisible();
  expect(document.title).toBe('Tareas | TaskFlow');
});
