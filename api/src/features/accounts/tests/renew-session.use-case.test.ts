import { beforeEach, describe, expect, it } from 'vitest';
import type { GrantedSession } from '../application/session-granter.ts';
import { SessionEndedError } from '../domain/accounts.errors.ts';
import { RENEWAL_GRACE_MS, SESSION_DURATION_MS } from '../domain/session.ts';
import { AccountsHarness } from './support/accounts-harness.ts';

let accounts: AccountsHarness;
let first: GrantedSession;
beforeEach(async () => {
  accounts = new AccountsHarness();
  first = await accounts.registerMarisol();
});

const renew = async (granted: GrantedSession): Promise<GrantedSession> =>
  accounts.renewSession.execute(granted.refreshToken.value);

describe('RenewSession', () => {
  it('FR-04 gives a new token for the same session, which still ends on the same day', async () => {
    accounts.advance(60_000);
    const second = await renew(first);
    expect(second.refreshToken.value).not.toBe(first.refreshToken.value);
    expect(second.refreshToken.expiresAt).toEqual(first.refreshToken.expiresAt);
    expect(accounts.store.sessions.size).toBe(1);
  });

  it('FR-04 two quick reloads with the same token both work, and so does what each one received', async () => {
    const fromFirstReload = await renew(first);
    accounts.advance(500);
    const fromSecondReload = await renew(first);

    accounts.advance(RENEWAL_GRACE_MS * 2);
    await expect(renew(fromFirstReload)).resolves.toBeDefined();
    await expect(renew(fromSecondReload)).resolves.toBeDefined();
  });

  it('FR-04 closes the session for everyone when an old token comes back', async () => {
    const second = await renew(first);
    accounts.advance(RENEWAL_GRACE_MS + 1);

    await expect(renew(first)).rejects.toBeInstanceOf(SessionEndedError);
    await expect(renew(second)).rejects.toBeInstanceOf(SessionEndedError);
    expect(accounts.eventNames.filter((name) => name === 'session.token-reused')).toHaveLength(1);
  });

  it('FR-04 using the old token again does not extend its grace period', async () => {
    await renew(first);
    accounts.advance(RENEWAL_GRACE_MS);
    await renew(first);
    accounts.advance(1);
    await expect(renew(first)).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('FR-04 rejects an expired session', async () => {
    accounts.advance(SESSION_DURATION_MS);
    await expect(renew(first)).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('FR-04 rejects a token that never existed', async () => {
    await expect(accounts.renewSession.execute('made-up')).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('FR-04 rejects the session of an account that no longer exists', async () => {
    accounts.store.users.clear();
    await expect(renew(first)).rejects.toBeInstanceOf(SessionEndedError);
  });
});

describe('SignOut', () => {
  it('FR-04 the session cannot be renewed after signing out', async () => {
    await accounts.signOut.execute(first.refreshToken.value);
    await expect(renew(first)).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('FR-04 signing out twice, or with a made-up token, does nothing and does not fail', async () => {
    await accounts.signOut.execute(first.refreshToken.value);
    await accounts.signOut.execute(first.refreshToken.value);
    await accounts.signOut.execute('made-up');
    expect(accounts.eventNames).toEqual(['account.registered', 'session.closed']);
  });
});
