import { jwtVerify } from 'jose';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MASTER_KEY, PUBLIC_ORIGIN, TestApp } from '../../../../tests/support/test-app.ts';
import { deriveKey } from '../../../core/security/derive-key.ts';
import { SESSION_DURATION_MS } from '../domain/session.ts';
import { Browser, newAccount } from './support/browser.ts';

const MINUTE_MS = 60_000;

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start();
});
afterAll(async () => {
  await app.stop();
});

const newBrowser = (address?: string): Browser => new Browser(app.server, address);

async function registered(): Promise<{ browser: Browser; account: ReturnType<typeof newAccount> }> {
  const browser = newBrowser();
  const account = newAccount();
  expect((await browser.register(account)).statusCode).toBe(201);
  return { browser, account };
}

/** La cookie de una sesión que se acaba de abrir. */
const renewalCookie = (): object => ({
  name: 'taskflow_refresh',
  value: expect.stringMatching(/^[\w-]{43}$/) as string,
  path: '/api/v1/sessions',
  expires: new Date(app.now.getTime() + SESSION_DURATION_MS),
  httpOnly: true,
  sameSite: 'Strict',
});

function countStatuses(responses: readonly { statusCode: number }[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const { statusCode } of responses) counts[statusCode] = (counts[statusCode] ?? 0) + 1;
  return counts;
}

describe('POST /users', () => {
  it('FR-01 creates the account, opens the session and answers only what the web needs', async () => {
    const account = newAccount();
    const response = await newBrowser().register({ ...account, email: account.email.toUpperCase() });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      accessToken: expect.any(String) as string,
      expiresIn: 900,
      user: { id: expect.any(String) as string, name: account.name, email: account.email },
    });
    expect(response.cookies).toEqual([renewalCookie()]);
  });

  it('FR-01 stores the password with Argon2id', async () => {
    const { account } = await registered();
    const { rows } = await sql<{ password_hash: string }>`
      SELECT password_hash FROM users WHERE email = ${account.email}`.execute(app.database);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('FR-01 shows the error of each field', async () => {
    const response = await newBrowser().register({ name: ' ', email: 'marisol', password: '123456789012' });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      errors: [
        { field: 'name', code: 'NAME_REQUIRED' },
        { field: 'email', code: 'EMAIL_INVALID' },
        { field: 'password', code: 'PASSWORD_TOO_COMMON' },
      ],
    });
  });

  it('FR-01 two registrations at the same time with one email create one account', async () => {
    const account = newAccount();
    const responses = await Promise.all([newBrowser().register(account), newBrowser().register(account)]);
    expect(countStatuses(responses)).toEqual({ 201: 1, 409: 1 });
    const rejected = responses.find(({ statusCode }) => statusCode === 409);
    expect(rejected?.json()).toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED' });
    expect(rejected?.cookies).toEqual([]);
  });
});

describe('POST /sessions', () => {
  it('FR-02 signs in with the email typed in another way', async () => {
    const { account } = await registered();
    const response = await newBrowser().signIn({ ...account, email: ` ${account.email.toUpperCase()} ` });
    expect(response.statusCode).toBe(201);
  });

  it('FR-02 opens another session that can be renewed, and the first one goes on', async () => {
    const { account, browser: computer } = await registered();
    const phone = newBrowser();
    expect((await phone.signIn(account)).cookies).toEqual([renewalCookie()]);
    expect((await phone.renew()).statusCode).toBe(200);
    expect((await computer.renew()).statusCode).toBe(200);
  });

  it('FR-02 answers the same whether the email exists or not', async () => {
    const { account } = await registered();
    const wrongPassword = await newBrowser().signIn({ ...account, password: 'another password' });
    const unknownEmail = await newBrowser().signIn(newAccount());

    const withoutId = { correlationId: '' };
    expect(wrongPassword.statusCode).toBe(401);
    expect({ ...wrongPassword.json<object>(), ...withoutId }).toEqual({ ...unknownEmail.json<object>(), ...withoutId });
    expect(Object.keys(wrongPassword.headers)).toEqual(Object.keys(unknownEmail.headers));
  });
});

describe('POST /sessions after too many attempts', () => {
  it('FR-03 lets only five of twenty simultaneous guesses reach the password', async () => {
    const { account } = await registered();
    const guesses = Array.from({ length: 20 }, () => newBrowser().signIn({ ...account, password: 'a guess' }));
    const responses = await Promise.all(guesses);
    expect(countStatuses(responses)).toEqual({ 401: 5, 429: 15 });

    const blocked = await newBrowser().signIn(account);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('300');
    expect(blocked.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
    expect((await newBrowser('198.51.100.4').signIn(account)).statusCode).toBe(201);
  });

  it('FR-03 ignores the address that a client claims when it does not come through the proxy', async () => {
    const guess = { email: newAccount().email, password: 'a guess' };
    const statuses: number[] = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const response = await app.server.inject({
        method: 'POST',
        url: '/api/v1/sessions',
        remoteAddress: '198.51.100.9',
        headers: { 'x-forwarded-for': `203.0.113.${String(attempt)}` },
        payload: guess,
      });
      statuses.push(response.statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });
});

describe('POST /sessions/current/tokens', () => {
  it('FR-04 gives another access token and another cookie', async () => {
    const { browser } = await registered();
    const before = browser.cookie;
    const response = await browser.renew();
    expect(response.statusCode).toBe(200);
    expect(browser.cookie).not.toBe(before);
  });

  it('FR-04 ten tabs that renew at the same moment all keep the session', async () => {
    const { browser } = await registered();
    const { cookie } = browser;
    const tabs = Array.from({ length: 10 }, () => Object.assign(newBrowser(), { cookie }));
    expect(countStatuses(await Promise.all(tabs.map((tab) => tab.renew())))).toEqual({ 200: 10 });

    app.advance(5 * MINUTE_MS);
    expect(countStatuses(await Promise.all(tabs.map((tab) => tab.renew())))).toEqual({ 200: 10 });
  });

  it('FR-04 a stolen token closes the session for the thief and for the owner', async () => {
    const { browser: owner } = await registered();
    const thief = Object.assign(newBrowser(), { cookie: owner.cookie });
    await owner.renew();
    app.advance(MINUTE_MS);

    const stolen = await thief.renew();
    expect(stolen.statusCode).toBe(401);
    expect(stolen.json()).toMatchObject({ code: 'SESSION_ENDED' });
    expect((await owner.renew()).statusCode).toBe(401);
    expect(app.logs.lines.at(-3)).toMatchObject({ channel: 'security', message: 'session.token-reused' });
  });

  it('FR-04 without a session answers 401 and removes the cookie that no longer works', async () => {
    const visitor = newBrowser();
    expect((await visitor.renew()).statusCode).toBe(401);
    visitor.cookie = 'taskflow_refresh=made-up';
    const response = await visitor.renew();
    expect(response.statusCode).toBe(401);
    expect(response.cookies).toMatchObject([{ name: 'taskflow_refresh', value: '', path: '/api/v1/sessions' }]);
  });
});

describe('DELETE /sessions/current', () => {
  it('FR-04 closes the session, which can no longer be renewed', async () => {
    const { browser } = await registered();
    const copy = Object.assign(newBrowser(), { cookie: browser.cookie });
    const response = await browser.signOut();
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(browser.cookie).toBe('');
    expect((await copy.renew()).statusCode).toBe(401);
  });

  it('FR-04 without a session has nothing to close, and it is not an error', async () => {
    expect((await newBrowser().signOut()).statusCode).toBe(204);
  });
});

describe('when the database is not available', () => {
  it('FR-04 failing to renew or to close the session does not take the cookie away', async () => {
    const brokenApp = await TestApp.start({ databaseAddress: { host: 'localhost', port: 1 } });
    const browser = Object.assign(new Browser(brokenApp.server), { cookie: 'taskflow_refresh=still-good' });
    for (const response of [await browser.renew(), await browser.signOut()]) {
      expect(response.statusCode).toBe(503);
      expect(response.cookies).toEqual([]);
    }
    await brokenApp.stop();
  });
});

describe('requests from another site', () => {
  it.each([
    ['another site', { 'sec-fetch-site': 'cross-site', origin: PUBLIC_ORIGIN }],
    ['another subdomain', { 'sec-fetch-site': 'same-site' }],
    ['an old browser on another site', { origin: 'https://evil.example' }],
    ['a client that does not say', {}],
  ])('FR-04 %s cannot renew nor close a session', async (_case, headers) => {
    const { browser } = await registered();
    for (const response of [await browser.renew(headers), await browser.signOut(headers)]) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ code: 'CROSS_SITE_REQUEST' });
      const record = { channel: 'security', correlationId: response.headers['x-correlation-id'] };
      expect(app.logs.lines).toContainEqual(
        expect.objectContaining({ ...record, message: 'request.cross-site-rejected' }),
      );
    }
    expect((await browser.renew()).statusCode).toBe(200);
  });

  it('FR-04 an old browser on our own site can renew', async () => {
    const { browser } = await registered();
    expect((await browser.renew({ origin: PUBLIC_ORIGIN })).statusCode).toBe(200);
  });
});

describe('the access token', () => {
  it('FR-04 signs an access token of 15 minutes that only names the person and the session', async () => {
    const response = await newBrowser().register(newAccount());
    const { accessToken, user } = response.json<{ accessToken: string; user: { id: string } }>();
    const issuedAt = new Date(response.cookies[0]?.expires ?? 0).getTime() / 1000 - 30 * 24 * 3600;
    const { payload, protectedHeader } = await jwtVerify(accessToken, deriveKey(MASTER_KEY, 'access-token'), {
      algorithms: ['HS256'],
      issuer: 'taskflow-api',
      audience: 'taskflow-web',
      currentDate: new Date(issuedAt * 1000),
    });
    expect(protectedHeader).toEqual({ alg: 'HS256', typ: 'at+jwt' });
    expect(payload).toEqual({
      iss: 'taskflow-api',
      aud: 'taskflow-web',
      sub: user.id,
      sid: expect.any(String) as string,
      iat: issuedAt,
      exp: issuedAt + 900,
    });
  });

  it('FR-04 an access token never outlives its session', async () => {
    const lastMinuteApp = await TestApp.start();
    const browser = new Browser(lastMinuteApp.server);
    await browser.register(newAccount());
    lastMinuteApp.advance(SESSION_DURATION_MS - MINUTE_MS);
    expect((await browser.renew()).json()).toMatchObject({ expiresIn: 60 });
    await lastMinuteApp.stop();
  });
});

describe('security of what is sent and written', () => {
  it('with HTTPS the browser refuses to send the cookie over an insecure connection', async () => {
    const secureApp = await TestApp.start({ publicOrigin: 'https://tareas.example.com' });
    const response = await new Browser(secureApp.server).register(newAccount());
    expect(response.cookies).toMatchObject([{ name: '__Secure-taskflow_refresh', secure: true, httpOnly: true }]);
    await secureApp.stop();
  });

  it('writes no email, name, password, token or address in the log', async () => {
    const { browser, account } = await registered();
    const refreshTokens = [browser.refreshToken];
    const response = await browser.signIn(account);
    refreshTokens.push(browser.refreshToken);
    await browser.renew();
    refreshTokens.push(browser.refreshToken);
    await browser.signIn({ ...account, password: 'a guess' });
    const { accessToken } = response.json<{ accessToken: string }>();
    const secrets = [
      account.email,
      account.name,
      account.password,
      'a guess',
      accessToken,
      ...refreshTokens,
      '203.0.113.7',
    ];
    for (const secret of secrets) expect(app.logs.text).not.toContain(secret);
  });
});
