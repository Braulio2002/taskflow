import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { marisol } from '../../../tests/api.ts';
import { AccountMenu } from '../components/AccountMenu.tsx';

function renderMenu({ isSigningOut = false } = {}) {
  const onSignOut = vi.fn();
  render(
    <>
      <AccountMenu user={marisol} onSignOut={onSignOut} isSigningOut={isSigningOut} />
      <button type="button">Afuera</button>
    </>,
  );
  return { user: userEvent.setup(), onSignOut };
}

const trigger = () => screen.getByRole('button', { name: /Cuenta de Marisol Quispe$/ });
const signOut = () => screen.queryByRole('button', { name: 'Cerrar sesión' });

test('opens to show the email and the way out', async () => {
  const { user, onSignOut } = renderMenu();
  expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  expect(signOut()).not.toBeInTheDocument();

  await user.click(trigger());

  expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(marisol.email)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  expect(onSignOut).toHaveBeenCalledTimes(1);
});

test('closes with Escape and returns the focus to its button', async () => {
  const { user } = renderMenu();
  await user.click(trigger());
  await user.tab();
  expect(signOut()).toHaveFocus();

  await user.keyboard('a{Escape}');

  expect(signOut()).not.toBeInTheDocument();
  expect(trigger()).toHaveFocus();
});

test.each([
  ['clicking outside', async (user: ReturnType<typeof userEvent.setup>) => user.click(document.body)],
  ['leaving with the keyboard', async (user: ReturnType<typeof userEvent.setup>) => user.tab({ shift: false })],
])('closes when %s', async (_way, leave) => {
  const { user } = renderMenu();
  await user.click(trigger());
  await user.tab();
  await user.click(screen.getByText(marisol.email));
  expect(signOut()).toBeInTheDocument();

  screen.getByRole('button', { name: 'Cerrar sesión' }).focus();
  await leave(user);

  expect(signOut()).not.toBeInTheDocument();
});

test('while signing out, pressing again does nothing', async () => {
  const { user, onSignOut } = renderMenu({ isSigningOut: true });
  await user.click(trigger());

  await user.click(screen.getByRole('button', { name: 'Cerrando sesión' }));

  expect(onSignOut).not.toHaveBeenCalled();
});
