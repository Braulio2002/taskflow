import type { Clock } from '../../../shared/application/clock.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import { SessionEndedError } from '../domain/accounts.errors.ts';
import { decideRenewal, type RefreshToken, type Session } from '../domain/session.ts';
import type { AccountsStores, AccountsUnitOfWork, RefreshTokenFactory } from './accounts.ports.ts';
import type { GrantedSession, SessionGranter } from './session-granter.ts';

interface Dependencies {
  readonly unitOfWork: AccountsUnitOfWork;
  readonly refreshTokens: RefreshTokenFactory;
  readonly sessionGranter: SessionGranter;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
}

/** FR-04: cambia el token de renovación por uno nuevo y entrega otro token de acceso. */
export class RenewSession {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(refreshToken: string): Promise<GrantedSession> {
    const { unitOfWork, refreshTokens } = this.#deps;
    const hash = refreshTokens.hash(refreshToken);

    // El error se lanza fuera de la transacción. Adentro desharía el cierre de una sesión con el token reutilizado.
    const granted = await unitOfWork.run(async (stores) => {
      const found = await stores.sessions.lockByTokenHash(hash);
      return found && this.#renew(stores, found.session, found.token);
    });
    if (granted === undefined) throw new SessionEndedError();
    return granted;
  }

  async #renew(
    { sessions, users }: AccountsStores,
    session: Session,
    token: RefreshToken,
  ): Promise<GrantedSession | undefined> {
    const { sessionGranter, securityLog, clock } = this.#deps;
    const now = clock.now();
    const decision = decideRenewal(session, token, now);
    if (decision === 'reused') {
      await sessions.revoke(session.id, now);
      securityLog.record({ event: 'session.token-reused', userId: session.userId, sessionId: session.id });
    }
    if (decision !== 'renew') return undefined;

    const user = await users.findById(session.userId);
    if (user === undefined) return undefined;
    const next = sessionGranter.createRefreshToken(session.id, now);
    // Dentro del margen el token ya estaba usado: se conserva la primera fecha, para no alargarlo sin fin.
    if (token.usedAt === null) await sessions.markTokenAsUsed(token, now);
    await sessions.addToken(next.token);
    return sessionGranter.grant(user, session, next);
  }
}
