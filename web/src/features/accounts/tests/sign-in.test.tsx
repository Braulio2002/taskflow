import { act, screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, holdAnswer, marisol, problem, sessionOf } from '../../../tests/api.ts';
import { SignInPage } from '../pages/SignInPage.tsx';
import { sessionStore } from '../store/session.store.ts';
import { renderPage } from './support/render-page.tsx';

const SESSIONS = '/api/v1/sessions';
const phrase = 'una frase larga y propia';

const email = () => screen.getByRole('textbox', { name: 'Correo' });
const password = () => screen.getByLabelText('Contraseña');
const submit = () => screen.getByRole('button', { name: 'Ingresar' });
/** Lo que el lector de pantalla dice por su cuenta. */
const notice = () =>
  screen
    .queryAllByRole('alert')
    .map((region) => region.textContent)
    .join('');

async function signIn(user: UserEvent) {
  await user.type(email(), marisol.email);
  await user.type(password(), phrase);
  await user.click(submit());
}

describe('FR-02 signing in', () => {
  test('opens the session', async () => {
    let received: unknown;
    api.use(
      http.post(SESSIONS, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json(sessionOf(marisol), { status: 201 });
      }),
    );
    const user = renderPage(SignInPage);

    await signIn(user);

    await waitFor(async () => {
      await expect(sessionStore.current()).resolves.toEqual({ status: 'signed-in', user: marisol });
    });
    expect(received).toEqual({ email: marisol.email, password: phrase });
    // Sigue ocupado hasta que aparece la página siguiente.
    expect(screen.getByRole('button', { name: 'Ingresando' })).toHaveAttribute('aria-disabled', 'true');
  });

  test('keeps the email and asks for the password again when they do not match', async () => {
    api.use(http.post(SESSIONS, () => problem(401, 'INVALID_CREDENTIALS')));
    const user = renderPage(SignInPage);

    await signIn(user);

    await waitFor(() => {
      expect(notice()).toBe('El correo o la contraseña no coinciden. Revísalos y vuelve a intentar.');
    });
    expect(email()).toHaveValue(marisol.email);
    expect(password()).toHaveValue('');
    expect(password()).toHaveFocus();
  });

  test('lets the password be seen', async () => {
    const user = renderPage(SignInPage);

    await user.click(screen.getByRole('button', { name: 'Mostrar la contraseña' }));
    expect(password()).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: 'Ocultar la contraseña' }));
    expect(password()).toHaveAttribute('type', 'password');
  });
});

describe('FR-02 what is missing or too long', () => {
  test('says which field is missing without asking the API', async () => {
    const user = renderPage(SignInPage);

    await user.type(email(), 'marisol.quispe@');
    await user.click(submit());

    await waitFor(() => {
      expect(email()).toHaveFocus();
    });
    expect(email()).toBeInvalid();
    expect(email()).toHaveAccessibleDescription('Escribe el correo completo, como nombre@empresa.com.');
    expect(password()).toHaveAccessibleDescription('Escribe tu contraseña.');
  });

  test('the error is announced even when the focus was already in that field', async () => {
    const user = renderPage(SignInPage);
    const onFocus = vi.fn();
    await user.type(email(), 'marisol');
    email().addEventListener('focus', onFocus);

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(onFocus).toHaveBeenCalledTimes(1);
    });
    expect(email()).toHaveFocus();
    expect(email()).toHaveAccessibleDescription('Escribe el correo completo, como nombre@empresa.com.');
  });

  test('says what is too long instead of blaming the server', async () => {
    const user = renderPage(SignInPage);
    await user.click(email());
    await user.paste(`${'a'.repeat(250)}@example.com`);
    await user.click(password());
    await user.paste('a'.repeat(513));

    await user.click(submit());

    await waitFor(() => {
      expect(email()).toHaveAccessibleDescription('Escribe el correo completo, como nombre@empresa.com.');
    });
    expect(password()).toHaveAccessibleDescription('Usa 128 caracteres o menos.');
  });
});

describe('FR-02 sending the form', () => {
  test('sends once, however many times it is pressed', async () => {
    const { untilReleased, release } = holdAnswer();
    const answer = vi.fn(async () => {
      await untilReleased;
      return problem(401, 'INVALID_CREDENTIALS');
    });
    api.use(http.post(SESSIONS, answer));
    const user = renderPage(SignInPage);

    await signIn(user);
    const button = await screen.findByRole('button', { name: 'Ingresando' });
    expect(screen.getByRole('status')).toHaveTextContent('Ingresando');
    await user.click(button);
    await user.type(email(), '{Enter}');
    release();

    await screen.findByRole('button', { name: 'Ingresar' });
    expect(answer).toHaveBeenCalledTimes(1);
  });

  test('shows a code when the server fails', async () => {
    api.use(http.post(SESSIONS, () => problem(503, 'SERVICE_UNAVAILABLE')));
    const user = renderPage(SignInPage);

    await signIn(user);

    await waitFor(() => {
      expect(notice()).toContain('Código del error: 7F3A-91C2');
    });
  });
});

test('FR-04 says that the session expired, and keeps the way back for whoever creates an account', () => {
  renderPage(SignInPage, '/sign-in?expired=true&returnTo=%2Ftasks%2F12');

  expect(notice()).toBe('Tu sesión venció. Ingresa otra vez para seguir donde estabas.');
  expect(screen.getByRole('link', { name: 'Crear una cuenta' })).toHaveAttribute(
    'href',
    '/register?expired=true&returnTo=%2Ftasks%2F12',
  );
});

const tooMany = vi.fn(() => problem(429, 'TOO_MANY_ATTEMPTS', { retryAfter: 290 }));

function answerTooManyAttempts(): void {
  beforeEach(() => {
    tooMany.mockClear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.use(http.post(SESSIONS, tooMany));
  });

  afterEach(() => {
    vi.useRealTimers();
  });
}

describe('FR-03 after too many attempts', () => {
  answerTooManyAttempts();

  test('says how many minutes are left, and then lets try again', async () => {
    const user = renderPage(SignInPage);
    await signIn(user);

    await waitFor(() => {
      expect(notice()).toBe('Hubo demasiados intentos. Vuelve a probar en 5 minutos.');
    });
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    // Quien usa el teclado no pierde su lugar, y repetir no envía nada.
    expect(submit()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(tooMany).toHaveBeenCalledTimes(1);

    // Faltan 4 minutos y algo: decir 4 haría volver antes de tiempo.
    act(() => {
      vi.advanceTimersByTime(40_000);
    });
    expect(notice()).toBe('Hubo demasiados intentos. Vuelve a probar en 5 minutos.');

    // El minuto que cambia se ve, pero no interrumpe a quien usa un lector de pantalla.
    act(() => {
      vi.advanceTimersByTime(200_000);
    });
    expect(screen.getByText('Hubo demasiados intentos. Vuelve a probar en 1 minuto.')).toBeVisible();
    expect(notice()).toBe('');

    act(() => {
      vi.advanceTimersByTime(51_000);
    });
    expect(screen.queryByText(/^Hubo demasiados intentos/)).not.toBeInTheDocument();
    expect(notice()).toBe('');
    expect(submit()).toHaveAttribute('aria-disabled', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('Ya puedes volver a probar.');
  });
});

describe('FR-03 when the wait ends, or with another email', () => {
  answerTooManyAttempts();

  test('when the wait ends, the notice of the expired session does not come back', async () => {
    const user = renderPage(SignInPage, '/sign-in?expired=true');
    await signIn(user);
    await waitFor(() => {
      expect(submit()).toHaveAttribute('aria-disabled', 'true');
    });

    act(() => {
      vi.advanceTimersByTime(291_000);
    });

    expect(submit()).toHaveAttribute('aria-disabled', 'false');
    expect(screen.queryByText(/^Tu sesión venció/)).not.toBeInTheDocument();
  });

  test('another email can be tried right away', async () => {
    const user = renderPage(SignInPage);
    await signIn(user);
    await waitFor(() => {
      expect(submit()).toHaveAttribute('aria-disabled', 'true');
    });

    await user.type(email(), '.pe');

    expect(submit()).toHaveAttribute('aria-disabled', 'false');
    expect(notice()).toBe('');
  });
});
