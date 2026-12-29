import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { announced } from '../../tests/announced.ts';
import { Notice, WindowFrame } from '../components/ui/index.ts';

const VISIBLE_MS = 10_000;
const onExpire = vi.fn<() => void>();
const onClick = vi.fn<() => void>();
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onExpire.mockClear();
  onClick.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

function show(notice: Partial<Parameters<typeof Notice>[0]> = {}) {
  render(
    <WindowFrame>
      <Notice
        tone="success"
        text="Completaste «Comprar pan»"
        action={{ text: 'Deshacer', onClick }}
        onExpire={onExpire}
        {...notice}
      />
    </WindowFrame>,
  );
  return userEvent.setup();
}

test('NFR-06 what went well waits for its turn to be read, and what failed interrupts', () => {
  show();
  show({ tone: 'error', text: 'No se eliminó la tarea.' });

  expect(announced('status')).toContain('Completaste «Comprar pan»');
  expect(announced('alert')).toContain('No se eliminó la tarea.');
});

test('a notice leaves by itself after ten seconds', () => {
  show();

  wait(VISIBLE_MS - 1);
  expect(onExpire).not.toHaveBeenCalled();
  wait(1);

  expect(onExpire).toHaveBeenCalledTimes(1);
});

test('NFR-06 it does not leave while someone is on its button', () => {
  show();
  act(() => {
    screen.getByRole('button', { name: 'Deshacer' }).focus();
  });

  wait(VISIBLE_MS);
  expect(onExpire).not.toHaveBeenCalled();

  act(() => {
    screen.getByRole('button', { name: 'Deshacer' }).blur();
  });
  wait(VISIBLE_MS);
  expect(onExpire).toHaveBeenCalledTimes(1);
});

test('while its action runs it stays, and pressing again does nothing', async () => {
  const user = show({ isBusy: true });

  await user.click(screen.getByRole('button', { name: 'Deshacer' }));
  act(() => {
    screen.getByRole('button', { name: 'Deshacer' }).blur();
  });
  wait(VISIBLE_MS);

  expect(onClick).not.toHaveBeenCalled();
  expect(onExpire).not.toHaveBeenCalled();
});

test('a notice that has to be attended does not leave', () => {
  show({ onExpire: undefined });

  wait(10 * VISIBLE_MS);

  expect(screen.getByText('Completaste «Comprar pan»')).toBeVisible();
});
