import { beforeEach, describe, expect, it } from 'vitest';
import { InvalidCredentialsError, TooManyAttemptsError } from '../domain/accounts.errors.ts';
import type { Email } from '../domain/email.ts';
import type { NewPassword } from '../domain/password.ts';
import { ATTEMPTS_WINDOW_MS, MAX_FAILED_ATTEMPTS } from '../domain/sign-in-attempts.ts';
import { AccountsHarness, clientAddress, marisol } from './support/accounts-harness.ts';

let accounts: AccountsHarness;
beforeEach(async () => {
  accounts = new AccountsHarness();
  await accounts.registerMarisol();
});

async function failTimes(times: number): Promise<void> {
  for (let attempt = 0; attempt < times; attempt += 1) {
    await expect(accounts.signInMarisol('not the password')).rejects.toBeInstanceOf(InvalidCredentialsError);
  }
}

describe('SignIn', () => {
  it('FR-02 opens another session with the right password', async () => {
    const granted = await accounts.signInMarisol();
    expect(granted.user.email).toBe(marisol.email);
    expect(accounts.store.sessions.size).toBe(2);
    expect(accounts.eventNames).toEqual(['account.registered', 'sign-in.succeeded']);
  });

  it('FR-02 accepts the password with its accents typed in another way', async () => {
    const email = 'jose@example.com' as Email;
    const password = 'canción del Rímac'.normalize('NFC');
    await accounts.registerUser.execute({ name: marisol.name, email, password: password as NewPassword });

    const signingIn = accounts.signIn.execute({ email, password: password.normalize('NFD'), clientAddress });
    await expect(signingIn).resolves.toBeDefined();
  });

  it('FR-02 fails the same way and checks one password, whether the email exists or not', async () => {
    const unknown = accounts.signIn.execute({ email: 'nadie@example.com' as Email, password: 'x', clientAddress });
    await expect(unknown).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(accounts.passwordHasher.checks).toBe(1);

    await expect(accounts.signInMarisol('x')).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(accounts.passwordHasher.checks).toBe(2);
  });
});

describe('SignIn after too many attempts', () => {
  it('FR-03 blocks the sixth failure in five minutes without checking the password', async () => {
    await failTimes(MAX_FAILED_ATTEMPTS);
    accounts.advance(60_000);

    await expect(accounts.signInMarisol()).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 240 });
    expect(accounts.passwordHasher.checks).toBe(MAX_FAILED_ATTEMPTS);
    const [registered] = accounts.events;
    expect(accounts.events.at(-1)).toEqual({ event: 'sign-in.blocked', userId: registered?.userId });
  });

  it('FR-03 blocks an email without an account in the same way', async () => {
    const guess = { email: 'nadie@example.com' as Email, password: 'x', clientAddress };
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      await expect(accounts.signIn.execute(guess)).rejects.toBeInstanceOf(InvalidCredentialsError);
    }
    await expect(accounts.signIn.execute(guess)).rejects.toBeInstanceOf(TooManyAttemptsError);
  });

  it('FR-03 lets the person try again when the five minutes end', async () => {
    await failTimes(MAX_FAILED_ATTEMPTS);
    accounts.advance(ATTEMPTS_WINDOW_MS);
    await expect(accounts.signInMarisol()).resolves.toBeDefined();
  });

  it('FR-03 starts counting again after signing in', async () => {
    await failTimes(MAX_FAILED_ATTEMPTS - 1);
    await accounts.signInMarisol();
    await failTimes(MAX_FAILED_ATTEMPTS);
    await expect(accounts.signInMarisol()).rejects.toBeInstanceOf(TooManyAttemptsError);
  });

  it('FR-03 does not block the person when someone else fails from another address', async () => {
    await failTimes(MAX_FAILED_ATTEMPTS);
    const fromHome = { email: marisol.email, password: marisol.password, clientAddress: '198.51.100.4' };
    await expect(accounts.signIn.execute(fromHome)).resolves.toBeDefined();
  });
});

describe('what SignIn writes in the security log', () => {
  it('FR-02 records each failure, and names the account only when it exists', async () => {
    const [marisolAccount] = accounts.store.users.values();
    await failTimes(1);
    const unknown = { email: 'nadie@example.com' as Email, password: 'x', clientAddress };
    await expect(accounts.signIn.execute(unknown)).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(accounts.events.slice(1)).toEqual([
      { event: 'sign-in.failed', userId: marisolAccount?.id },
      { event: 'sign-in.failed' },
    ]);
  });

  it('never writes the email, the password or the address in the security log', async () => {
    await failTimes(1);
    const written = JSON.stringify(accounts.events);
    expect(written).not.toContain(marisol.email);
    expect(written).not.toContain('not the password');
    expect(written).not.toContain(clientAddress);
  });
});
