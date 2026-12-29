import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestApp } from '../../../../tests/support/test-app.ts';
import type { Email } from '../domain/email.ts';
import type { PersonName } from '../domain/person-name.ts';
import { ATTEMPTS_WINDOW_MS, MAX_FAILED_ATTEMPTS } from '../domain/sign-in-attempts.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { User } from '../domain/user.ts';
import type { AccountsTables } from '../infrastructure/accounts.tables.ts';
import { KyselyAccountsUnitOfWork } from '../infrastructure/kysely-accounts-unit-of-work.ts';
import { Browser, newAccount, type NewAccount } from './support/browser.ts';

let app: TestApp;
let unitOfWork: KyselyAccountsUnitOfWork;
beforeAll(async () => {
  app = await TestApp.start();
  unitOfWork = new KyselyAccountsUnitOfWork(app.database.$extendTables<AccountsTables>());
});
afterAll(async () => {
  await app.stop();
});

async function registered(): Promise<{ browser: Browser; account: NewAccount }> {
  const browser = new Browser(app.server);
  const account = newAccount();
  await browser.register(account);
  return { browser, account };
}

/** Un intento detrás de otro: aquí importa el orden, no la simultaneidad. */
async function failTimes(account: NewAccount, times: number): Promise<number[]> {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    const response = await new Browser(app.server).signIn({ ...account, password: 'not the password' });
    statuses.push(response.statusCode);
  }
  return statuses;
}

const FIVE_FAILURES = Array.from({ length: MAX_FAILED_ATTEMPTS }, () => 401);

describe('the attempts table', () => {
  it('FR-03 blocks until the five minutes end, and then counts from zero', async () => {
    const { account, browser } = await registered();
    expect(await failTimes(account, MAX_FAILED_ATTEMPTS)).toEqual(FIVE_FAILURES);

    app.advance(ATTEMPTS_WINDOW_MS - 1);
    const blocked = await browser.signIn(account);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('1');

    app.advance(1);
    expect(await failTimes(account, MAX_FAILED_ATTEMPTS)).toEqual(FIVE_FAILURES);
    expect((await browser.signIn(account)).statusCode).toBe(429);
  });

  it('FR-03 forgets the failures of someone who finally signs in', async () => {
    const { account, browser } = await registered();
    await failTimes(account, MAX_FAILED_ATTEMPTS - 1);
    expect((await browser.signIn(account)).statusCode).toBe(201);
    expect(await failTimes(account, MAX_FAILED_ATTEMPTS)).toEqual(FIVE_FAILURES);
  });

  it('FR-03 signing in with an account does not forget the failures of another one', async () => {
    const victim = await registered();
    const attacker = await registered();
    await failTimes(victim.account, MAX_FAILED_ATTEMPTS);
    expect((await attacker.browser.signIn(attacker.account)).statusCode).toBe(201);
    expect((await victim.browser.signIn(victim.account)).statusCode).toBe(429);
  });
});

const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

async function isSomeoneWaitingForALock(): Promise<boolean> {
  const { rows } = await sql<{ waiting: boolean }>`
    SELECT EXISTS (
      SELECT FROM pg_stat_activity
      WHERE usename = current_user AND datname = current_database() AND wait_event_type = 'Lock'
    ) AS waiting`.execute(app.database);
  return rows[0]?.waiting === true;
}

describe('the sessions tables', () => {
  it('FR-04 keep the SHA-256 of the token, which cannot rebuild the cookie', async () => {
    const { browser, account } = await registered();
    const { rows } = await sql<{ token_hash: Buffer }>`
      SELECT token_hash FROM users
      JOIN sessions ON user_id = users.id
      JOIN refresh_tokens ON session_id = sessions.id
      WHERE email = ${account.email}`.execute(app.database);
    expect(rows).toEqual([{ token_hash: sha256(browser.refreshToken) }]);
  });

  it('FR-04 two renewals of the same session go one after the other', async () => {
    const { browser } = await registered();
    const hash = sha256(browser.refreshToken);
    const order: string[] = [];
    let second: Promise<void> | undefined;

    await unitOfWork.run(async ({ sessions }) => {
      await sessions.lockByTokenHash(hash);
      second = unitOfWork.run(async (stores) => {
        await stores.sessions.lockByTokenHash(hash);
        order.push('second');
      });
      await expect.poll(isSomeoneWaitingForALock).toBe(true);
      order.push('first');
    });
    await second;
    expect(order).toEqual(['first', 'second']);
  });
});

describe('the unit of work', () => {
  it('FR-01 saves everything or nothing', async () => {
    const user: User = {
      id: crypto.randomUUID() as UserId,
      name: 'Marisol Quispe' as PersonName,
      email: newAccount().email as Email,
      passwordHash: '$argon2id$made-up',
      createdAt: new Date('2026-12-28T14:00:00.000Z'),
    };
    const interrupted = unitOfWork.run(async ({ users }) => {
      await users.add(user);
      throw new Error('the session could not be saved');
    });

    await expect(interrupted).rejects.toThrow('the session could not be saved');
    expect(await unitOfWork.run(async ({ users }) => users.findByEmail(user.email))).toBeUndefined();
  });
});
