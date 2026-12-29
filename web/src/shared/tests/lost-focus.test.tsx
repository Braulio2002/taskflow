import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { useLostFocus } from '../hooks/useLostFocus.ts';

const recover = vi.fn<(place: string | null) => void>();
const describePlace = (control: Element): string | null => control.textContent;

/** Un botón que se va al usarlo, y otro control al que se puede ir. */
function Panel() {
  const [isOpen, setIsOpen] = useState(true);
  useLostFocus(describePlace, recover);
  const close = () => {
    setIsOpen(false);
  };
  return (
    <>
      {isOpen && <button onClick={close}>Cerrar</button>}
      <button onFocus={close}>Seguir</button>
    </>
  );
}

test('NFR-06 when the control with the focus goes away, it says where it was', async () => {
  const user = userEvent.setup();
  render(<Panel />);

  await user.click(screen.getByRole('button', { name: 'Cerrar' }));

  expect(recover).toHaveBeenCalledExactlyOnceWith('Cerrar');
});

test('NFR-06 who already moved to another control stays there', async () => {
  recover.mockClear();
  const user = userEvent.setup();
  render(<Panel />);
  screen.getByRole('button', { name: 'Cerrar' }).focus();

  await user.tab();

  expect(screen.queryByRole('button', { name: 'Cerrar' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Seguir' })).toHaveFocus();
  expect(recover).not.toHaveBeenCalled();
});
