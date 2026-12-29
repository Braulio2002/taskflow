import { SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { SecurityEvent } from '../../../shared/application/security-log.ts';
import { UnauthenticatedError } from '../../../shared/domain/unauthenticated.error.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { Authenticate } from '../application/authenticate.use-case.ts';
import { openSession, SESSION_DURATION_MS, type SessionId } from '../domain/session.ts';
import { JwtAccessTokens } from '../infrastructure/jwt-access-tokens.ts';

const now = new Date('2026-12-29T14:00:00.000Z');
const after = (milliseconds: number): Date => new Date(now.getTime() + milliseconds);
const QUARTER_HOUR_MS = 15 * 60_000;

const key = new Uint8Array(32).fill(1);
const accessTokens = new JwtAccessTokens(key);
const session = openSession('session-1' as SessionId, 'user-1' as UserId, now);
const { value: token } = await accessTokens.issue(session, now);

const claims = { sub: 'user-1', iss: 'taskflow-api', aud: 'taskflow-web', exp: after(60_000).getTime() / 1000 };
const signed = (payload: object, header: object = {}, signingKey = key): Promise<string> =>
  new SignJWT({ ...payload }).setProtectedHeader({ alg: 'HS256', typ: 'at+jwt', ...header }).sign(signingKey);

async function authenticate(accessToken: string | undefined, at = now): Promise<string | SecurityEvent[]> {
  const events: SecurityEvent[] = [];
  const securityLog = {
    record: (event: SecurityEvent) => {
      events.push(event);
    },
  };
  const useCase = new Authenticate({ accessTokens, securityLog, clock: { now: () => at } });
  return useCase.execute(accessToken).catch((error: unknown) => {
    expect(error).toBeInstanceOf(UnauthenticatedError);
    return events;
  });
}

describe('Authenticate', () => {
  it('FR-11 recognizes the person of a token until its last second', async () => {
    expect(await authenticate(token)).toBe('user-1');
    expect(await authenticate(token, after(QUARTER_HOUR_MS - 1000))).toBe('user-1');
  });

  it('FR-04 a token that expired is not something to investigate', async () => {
    expect(await authenticate(token, after(QUARTER_HOUR_MS))).toEqual([]);
  });

  it('FR-11 asks for a token', async () => {
    expect(await authenticate(undefined)).toEqual([]);
  });

  it.each([
    ['is not a token', async () => Promise.resolve('abc')],
    ['has another signature', async () => signed(claims, {}, new Uint8Array(32).fill(2))],
    ['is not signed', async () => Promise.resolve(new UnsecuredJWT(claims).encode())],
    ['uses another algorithm', async () => signed(claims, { alg: 'HS512' }, new Uint8Array(64).fill(1))],
    ['is of another type', async () => signed(claims, { typ: 'JWT' })],
    ['comes from another issuer', async () => signed({ ...claims, iss: 'someone-else' })],
    ['is for another application', async () => signed({ ...claims, aud: 'another-app' })],
    ['never expires', async () => signed({ sub: claims.sub, iss: claims.iss, aud: claims.aud })],
    ['does not say whose it is', async () => signed({ iss: claims.iss, aud: claims.aud, exp: claims.exp })],
  ])('FR-11 rejects and records one that %s', async (_case, forge) => {
    expect(await authenticate(await forge())).toEqual([{ event: 'access-token.rejected' }]);
  });

  it('FR-04 a token never outlives its session', async () => {
    const almostOver = after(SESSION_DURATION_MS - 5000);
    const last = await accessTokens.issue(session, almostOver);
    expect(last.expiresInSeconds).toBe(5);
    expect(await authenticate(last.value, session.expiresAt)).toEqual([]);
  });
});
