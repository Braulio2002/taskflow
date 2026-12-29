import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { App } from '../../App.tsx';
import { routes } from '../../router.tsx';

/** Abre TaskFlow en una dirección, como si se acabara de cargar. */
export function openApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  const address = (): string => router.state.location.pathname + router.state.location.search;
  return { user: userEvent.setup(), address };
}
