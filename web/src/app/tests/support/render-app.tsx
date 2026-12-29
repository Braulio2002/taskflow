import { act, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { sessionStore } from '../../../features/accounts/index.ts';
import { App } from '../../App.tsx';
import { routes } from '../../router.tsx';

/** Abre TaskFlow en una dirección, como si se acabara de cargar. Antes se puede haber estado en otras. */
export function openApp(path: string, previous: readonly string[] = []) {
  sessionStore.refresh();
  const router = createMemoryRouter(routes, { initialEntries: [...previous, path] });
  render(<App router={router} />);
  const address = (): string => router.state.location.pathname + router.state.location.search;
  const goBack = async (): Promise<void> => act(async () => router.navigate(-1));
  return { user: userEvent.setup(), address, goBack };
}
