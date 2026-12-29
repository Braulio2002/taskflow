import type { Clock } from '../../../shared/application/clock.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import { isRevoked } from '../domain/session.ts';
import type { AccountsUnitOfWork, RefreshTokenFactory } from './accounts.ports.ts';

interface Dependencies {
  readonly unitOfWork: AccountsUnitOfWork;
  readonly refreshTokens: RefreshTokenFactory;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
}

/** FR-04: cierra la sesión. Repetirlo, o hacerlo con un token que ya no existe, no es un error. */
export class SignOut {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(refreshToken: string): Promise<void> {
    const { unitOfWork, refreshTokens, securityLog, clock } = this.#deps;
    const hash = refreshTokens.hash(refreshToken);

    const closed = await unitOfWork.run(async ({ sessions }) => {
      const found = await sessions.lockByTokenHash(hash);
      if (found === undefined || isRevoked(found.session)) return undefined;
      await sessions.revoke(found.session.id, clock.now());
      return found.session;
    });
    if (closed) securityLog.record({ event: 'session.closed', userId: closed.userId, sessionId: closed.id });
  }
}
