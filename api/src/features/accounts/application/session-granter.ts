import type { RefreshToken, Session, SessionId } from '../domain/session.ts';
import type { User } from '../domain/user.ts';
import type { AccessToken, AccessTokenIssuer, RefreshTokenFactory } from './accounts.ports.ts';

/** Lo que recibe la persona al registrarse, ingresar o renovar. */
export interface GrantedSession {
  readonly user: User;
  readonly accessToken: AccessToken;
  readonly refreshToken: { readonly value: string; readonly expiresAt: Date };
}

export interface CreatedRefreshToken {
  readonly value: string;
  readonly token: RefreshToken;
}

/** Los tres casos de uso que entregan una sesión la entregan igual. */
export class SessionGranter {
  readonly #accessTokens: AccessTokenIssuer;
  readonly #refreshTokens: RefreshTokenFactory;

  constructor(accessTokens: AccessTokenIssuer, refreshTokens: RefreshTokenFactory) {
    this.#accessTokens = accessTokens;
    this.#refreshTokens = refreshTokens;
  }

  createRefreshToken(sessionId: SessionId, now: Date): CreatedRefreshToken {
    const { value, hash } = this.#refreshTokens.create();
    return { value, token: { hash, sessionId, createdAt: now, usedAt: null } };
  }

  async grant(user: User, session: Session, refreshToken: CreatedRefreshToken): Promise<GrantedSession> {
    return {
      user,
      accessToken: await this.#accessTokens.issue(session, refreshToken.token.createdAt),
      refreshToken: { value: refreshToken.value, expiresAt: session.expiresAt },
    };
  }
}
