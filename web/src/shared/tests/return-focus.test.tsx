import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';
import { useReturnFocus } from '../hooks/useReturnFocus.ts';

/** Una búsqueda que se abre en el lugar de su botón, y otro control al que se puede ir mientras tanto. */
function Search() {
  const [isOpen, setIsOpen] = useState(false);
  const openButton = useReturnFocus(isOpen);
  const toggle = () => {
    setIsOpen(!isOpen);
  };
  return (
    <>
      {isOpen ? (
        <button onClick={toggle} onKeyDown={toggle}>
          Cerrar
        </button>
      ) : (
        <button ref={openButton} onClick={toggle}>
          Abrir
        </button>
      )}
      <a href="/tasks" onFocus={isOpen ? toggle : undefined}>
        Tareas
      </a>
    </>
  );
}

test('NFR-06 closing gives the focus back to the button that opened it', async () => {
  const user = userEvent.setup();
  render(<Search />);
  expect(document.body).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'Abrir' }));
  await user.click(screen.getByRole('button', { name: 'Cerrar' }));

  expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus();
});

test('NFR-06 who already moved to another place is not brought back', async () => {
  const user = userEvent.setup();
  render(<Search />);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));

  await user.click(screen.getByRole('link', { name: 'Tareas' }));

  expect(screen.getByRole('button', { name: 'Abrir' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Tareas' })).toHaveFocus();
});
