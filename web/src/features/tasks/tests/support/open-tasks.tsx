import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter, Outlet } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { WindowFrame } from '../../../../shared/components/ui/index.ts';
import { marisol, sessionOf } from '../../../../tests/api.ts';
import { loadPages } from '../../../../tests/load-pages.ts';
import { sessionStore } from '../../../accounts/index.ts';
import { tasksRoutes } from '../../index.ts';

await loadPages(tasksRoutes);

/** La ventana de la aplicación, que es donde se escriben los avisos. */
function Shell() {
  return (
    <WindowFrame layout="app">
      <Outlet />
    </WindowFrame>
  );
}

/** Abre las tareas en una dirección, con la sesión ya iniciada. */
export function openTasks(path = '/tasks', previous: readonly string[] = []) {
  sessionStore.open(sessionOf(marisol));
  const router = createMemoryRouter([{ Component: Shell, children: tasksRoutes }], {
    initialEntries: [...previous, path],
  });
  // Cuántas veces se reintenta lo decide la aplicación, y se prueba con ella.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const address = (): string => router.state.location.pathname + router.state.location.search;
  const goBack = async (): Promise<void> => act(async () => router.navigate(-1));
  // Sin pausas entre las teclas: cuánto tarde el equipo no cambia lo que se busca ni lo que se envía.
  return { user: userEvent.setup({ delay: null }), address, goBack, queryClient };
}

/** El grupo con ese título, con todo lo que tiene dentro. */
export async function findGroup(title: RegExp) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  const group = heading.closest('section');
  if (group === null) throw new Error(`${heading.textContent} is not the title of a group`);
  return within(group);
}

/** Los títulos de las tareas que se ven en la lista, en su orden. */
export function listedTitles(): (string | null)[] {
  return screen.queryAllByRole('listitem').map((row) => within(row).getByRole('link').textContent);
}

/** La tarea que se ve al lado de la lista. */
export const findDetail = async (title: string) => {
  await screen.findByRole('heading', { level: 2, name: title });
  const detail = within(screen.getByRole('complementary'));
  detail.getByRole('heading', { level: 2, name: title });
  return detail;
};
