import type { Branded } from '../../../shared/domain/branded.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';

export type SessionId = Branded<string, 'SessionId'>;

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_DURATION_MS = 30 * DAY_MS;

/**
 * Recargar dos veces seguidas envía el mismo token dos veces, porque la segunda sale antes de recibir la cookie nueva.
 * Durante este tiempo no se toma como un robo.
 */
export const RENEWAL_GRACE_MS = 30_000;

export interface Session {
  readonly id: SessionId;
  readonly userId: UserId;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

/** El token con el que se renueva la sesión. Se guarda su hash, nunca el token. */
export interface RefreshToken {
  readonly hash: Uint8Array;
  readonly sessionId: SessionId;
  readonly createdAt: Date;
  readonly usedAt: Date | null;
}

export function openSession(id: SessionId, userId: UserId, now: Date): Session {
  return { id, userId, createdAt: now, expiresAt: new Date(now.getTime() + SESSION_DURATION_MS), revokedAt: null };
}

export function isRevoked(session: Session): boolean {
  return session.revokedAt !== null;
}

export type RenewalDecision = 'renew' | 'ended' | 'reused';

/** `reused` significa que alguien más pudo copiar el token: la sesión se cierra para los dos. */
export function decideRenewal(session: Session, token: RefreshToken, now: Date): RenewalDecision {
  if (isRevoked(session) || now >= session.expiresAt) return 'ended';
  if (token.usedAt === null) return 'renew';
  return now.getTime() - token.usedAt.getTime() <= RENEWAL_GRACE_MS ? 'renew' : 'reused';
}
