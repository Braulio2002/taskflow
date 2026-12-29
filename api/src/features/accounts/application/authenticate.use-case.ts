import type { Clock } from '../../../shared/application/clock.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import { UnauthenticatedError } from '../../../shared/domain/unauthenticated.error.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { AccessTokenVerifier } from './accounts.ports.ts';

interface Dependencies {
  readonly accessTokens: AccessTokenVerifier;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
}

/** FR-11: reconoce a la persona por su token, sin consultar la base (ADR 0008). */
export class Authenticate {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(accessToken: string | undefined): Promise<UserId> {
    const { accessTokens, securityLog, clock } = this.#deps;
    if (accessToken === undefined) throw new UnauthenticatedError();
    const verified = await accessTokens.verify(accessToken, clock.now());
    if (verified.ok) return verified.value;
    // Que un token venza es lo normal. Uno que no firmamos nosotros es algo que alguien probó.
    if (verified.code === 'TOKEN_INVALID') securityLog.record({ event: 'access-token.rejected' });
    throw new UnauthenticatedError();
  }
}
