import { beforeEach, describe, expect, it } from 'vitest';
import { EmailAlreadyRegisteredError } from '../domain/accounts.errors.ts';
import { AccountsHarness, marisol } from './support/accounts-harness.ts';

describe('RegisterUser', () => {
  let accounts: AccountsHarness;
  beforeEach(() => {
    accounts = new AccountsHarness();
  });

  it('FR-01 creates the account and leaves the session open', async () => {
    const granted = await accounts.registerMarisol();

    expect(granted.user).toMatchObject({ name: marisol.name, email: marisol.email });
    expect(granted.accessToken.expiresInSeconds).toBe(900);
    const [session] = accounts.store.sessions.values();
    expect(session).toMatchObject({ userId: granted.user.id, expiresAt: granted.refreshToken.expiresAt });
    await expect(accounts.renewSession.execute(granted.refreshToken.value)).resolves.toBeDefined();
  });

  it('FR-01 stores the hash and never the password', async () => {
    const { user } = await accounts.registerMarisol();
    expect(user.passwordHash).toBe(`hash of ${marisol.password}`);
  });

  it('FR-01 rejects a second account with the same email and leaves nothing half done', async () => {
    await accounts.registerMarisol();
    await expect(accounts.registerMarisol()).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);

    expect(accounts.store.users.size).toBe(1);
    expect(accounts.store.sessions.size).toBe(1);
    expect(accounts.eventNames).toEqual(['account.registered']);
  });

  it('records who registered without writing any personal data', async () => {
    const { user } = await accounts.registerMarisol();
    const [session] = accounts.store.sessions.values();
    expect(accounts.events).toEqual([{ event: 'account.registered', userId: user.id, sessionId: session?.id }]);
  });
});
