import { SignJWT } from 'jose';
import type { AccessToken, AccessTokenIssuer } from '../application/accounts.ports.ts';
import type { Session } from '../domain/session.ts';

const ACCESS_TOKEN_SECONDS = 15 * 60;
const TOKEN_ISSUER = 'taskflow-api';
const TOKEN_AUDIENCE = 'taskflow-web';
const TOKEN_ALGORITHM = 'HS256';

export class JwtAccessTokenIssuer implements AccessTokenIssuer {
  readonly #key: Uint8Array;

  constructor(key: Uint8Array) {
    this.#key = key;
  }

  async issue(session: Session, now: Date): Promise<AccessToken> {
    const issuedAt = Math.floor(now.getTime() / 1000);
    // Un token no puede vivir más que su sesión.
    const sessionEndsAt = Math.floor(session.expiresAt.getTime() / 1000);
    const expiresAt = Math.min(issuedAt + ACCESS_TOKEN_SECONDS, sessionEndsAt);

    const value = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: TOKEN_ALGORITHM, typ: 'at+jwt' })
      .setSubject(session.userId)
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.#key);
    return { value, expiresInSeconds: expiresAt - issuedAt };
  }
}
