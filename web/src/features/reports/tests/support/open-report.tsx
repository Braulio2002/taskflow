import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter, Outlet } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import { WindowFrame } from '../../../../shared/components/ui/index.ts';
import { holdAnswer, marisol, sessionOf } from '../../../../tests/api.ts';
import { loadPages } from '../../../../tests/load-pages.ts';
import { NOW } from '../../../../tests/tasks-api.ts';
import { sessionStore } from '../../../accounts/index.ts';
import { REPORT_PATH, reportsRoutes } from '../../index.ts';

await loadPages(reportsRoutes);

/** La ventana de la aplicación, que es donde se escriben los avisos. */
function Shell() {
  return (
    <WindowFrame layout="app">
      <Outlet />
    </WindowFrame>
  );
}

/** Abre el reporte con la sesión ya iniciada. El reloj solo avanza con `letPass`. */
export function openReport() {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
  sessionStore.open(sessionOf(marisol));
  const elsewhere = { path: '/', element: 'Otra página' };
  const router = createMemoryRouter([{ Component: Shell, children: [...reportsRoutes, elsewhere] }], {
    initialEntries: [REPORT_PATH],
  });
  // Cuántas veces se reintenta lo decide la aplicación, y se prueba con ella.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const goTo = async (path: string): Promise<void> => act(async () => router.navigate(path));
  return { user: userEvent.setup({ delay: null }), goTo, untilAnswered: async () => untilAnswered(queryClient) };
}

/**
 * Espera la respuesta de lo que ya se pidió. `waitFor` no sirve si la respuesta no cambia lo que se ve: con el reloj
 * detenido solo vuelve a mirar cuando cambia la pantalla.
 */
const untilAnswered = async (queryClient: QueryClient): Promise<void> =>
  act(async () => {
    const { untilReleased, release } = holdAnswer();
    const check = (): void => {
      if (queryClient.isFetching() === 0) release();
    };
    const stop = queryClient.getQueryCache().subscribe(check);
    check();
    await untilReleased;
    stop();
  });

export const letPass = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

export const button = (name: string): HTMLElement => screen.getByRole('button', { name });
export const findButton = async (name: string): Promise<HTMLElement> => screen.findByRole('button', { name });
export const findTitle = async (name: string): Promise<HTMLElement> => screen.findByRole('heading', { level: 2, name });

/** Los pasos del reporte, como los lee un lector de pantalla. */
export function steps(): (string | null)[] {
  return Array.from(document.querySelectorAll('ol > li'), (step) => step.textContent);
}
