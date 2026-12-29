import { errors, jwtVerify, SignJWT } from 'jose';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { AccessToken, AccessTokenIssuer, AccessTokenVerifier } from '../application/accounts.ports.ts';
import type { Session } from '../domain/session.ts';

const ACCESS_TOKEN_SECONDS = 15 * 60;
const TOKEN_ISSUER = 'taskflow-api';
const TOKEN_AUDIENCE = 'taskflow-web';
const TOKEN_ALGORITHM = 'HS256';
const HEADER_TYPE = 'at+jwt';

/** Firma y reconoce los tokens en el mismo lugar: lo que se promete al firmar es lo que se exige al recibir. */
export class JwtAccessTokens implements AccessTokenIssuer, AccessTokenVerifier {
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
      .setProtectedHeader({ alg: TOKEN_ALGORITHM, typ: HEADER_TYPE })
      .setSubject(session.userId)
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.#key);
    return { value, expiresInSeconds: expiresAt - issuedAt };
  }

  async verify(token: string, now: Date): Promise<Parsed<UserId, 'TOKEN_EXPIRED' | 'TOKEN_INVALID'>> {
    try {
      const { payload } = await jwtVerify<{ sub: string }>(token, this.#key, {
        // El algoritmo lo decide el servidor. Si lo eligiera el token, podría llegar uno sin firma.
        algorithms: [TOKEN_ALGORITHM],
        typ: HEADER_TYPE,
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
        requiredClaims: ['sub', 'exp'],
        currentDate: now,
      });
      return { ok: true, value: payload.sub as UserId };
    } catch (error) {
      if (error instanceof errors.JWTExpired) return { ok: false, code: 'TOKEN_EXPIRED' };
      if (error instanceof errors.JOSEError) return { ok: false, code: 'TOKEN_INVALID' };
      throw error;
    }
  }
}
