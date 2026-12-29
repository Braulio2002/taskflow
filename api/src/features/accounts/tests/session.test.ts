import { describe, expect, it } from 'vitest';
import {
  decideRenewal,
  openSession,
  RENEWAL_GRACE_MS,
  SESSION_DURATION_MS,
  type SessionId,
} from '../domain/session.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';

const start = new Date('2026-12-28T14:00:00.000Z');
const after = (milliseconds: number): Date => new Date(start.getTime() + milliseconds);

const session = openSession('session-1' as SessionId, 'user-1' as UserId, start);
const freshToken = { hash: new Uint8Array(32), sessionId: session.id, createdAt: start, usedAt: null };
const usedToken = { ...freshToken, usedAt: start };

describe('openSession', () => {
  it('FR-04 lasts 30 days', () => {
    expect(session.expiresAt).toEqual(new Date('2027-01-27T14:00:00.000Z'));
    expect(session.revokedAt).toBeNull();
  });
});

describe('decideRenewal', () => {
  it('FR-04 renews with a token that nobody has used', () => {
    expect(decideRenewal(session, freshToken, after(1))).toBe('renew');
  });

  it('FR-04 renews until just before the session expires', () => {
    expect(decideRenewal(session, freshToken, after(SESSION_DURATION_MS - 1))).toBe('renew');
    expect(decideRenewal(session, freshToken, after(SESSION_DURATION_MS))).toBe('ended');
  });

  it('FR-04 accepts the previous token during the grace period, for two quick reloads', () => {
    expect(decideRenewal(session, usedToken, after(RENEWAL_GRACE_MS))).toBe('renew');
  });

  it('FR-04 treats the previous token as stolen after the grace period', () => {
    expect(decideRenewal(session, usedToken, after(RENEWAL_GRACE_MS + 1))).toBe('reused');
  });

  it('FR-04 never renews a closed session, even inside the grace period', () => {
    const closed = { ...session, revokedAt: start };
    expect(decideRenewal(closed, freshToken, after(1))).toBe('ended');
    expect(decideRenewal(closed, usedToken, after(1))).toBe('ended');
  });
});
