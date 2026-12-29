import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, test, vi } from 'vitest';
import { FailurePage } from '../pages/FailurePage.tsx';

test('FR-18 an error while drawing a page shows a message, and the page can be loaded again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let isBroken = true;
  function Page() {
    if (isBroken) throw new TypeError('x is undefined');
    return <h1>Tareas</h1>;
  }
  const router = createMemoryRouter([
    { path: '/', loader: async () => Promise.resolve(null), Component: Page, ErrorBoundary: FailurePage },
  ]);
  render(<RouterProvider router={router} />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveAccessibleDescription(/^Algo falló/);
  expect(screen.queryByText(/^Código del error/)).not.toBeInTheDocument();

  isBroken = false;
  await userEvent.click(screen.getByRole('button', { name: 'Volver a cargar' }));

  expect(await screen.findByRole('heading', { name: 'Tareas' })).toBeVisible();
});

test('FR-18 a page that opens at once when it is loaded again does not keep the error', async () => {
  const lazy = vi
    .fn<() => Promise<{ Component: () => React.ReactNode }>>()
    .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    .mockResolvedValue({ Component: () => <h1>Tareas</h1> });
  const router = createMemoryRouter([{ path: '/', lazy, ErrorBoundary: FailurePage }], {
    initialEntries: ['/before', '/?search=factura#notas'],
  });
  render(<RouterProvider router={router} onError={vi.fn()} />);

  const reload = await screen.findByRole('button', { name: 'Volver a cargar' });
  // Dentro de `act` todo se dibuja de una vez: así de rápido puede ser, y «cargando» nunca llega a verse.
  await act(async () => {
    reload.click();
    await vi.waitFor(() => {
      expect(router.state.errors).toBeNull();
    });
  });

  expect(screen.getByRole('heading', { name: 'Tareas' })).toBeVisible();
  expect(router.state.location.search).toBe('?search=factura');
  // «Atrás» vuelve a donde se estaba, no a otra copia de esta página.
  await act(async () => router.navigate(-1));
  expect(router.state.location.pathname).toBe('/before');
});
