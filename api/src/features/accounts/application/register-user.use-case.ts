import type { Clock } from '../../../shared/application/clock.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import type { Email } from '../domain/email.ts';
import type { NewPassword } from '../domain/password.ts';
import type { PersonName } from '../domain/person-name.ts';
import { openSession, type SessionId } from '../domain/session.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { User } from '../domain/user.ts';
import type { AccountsUnitOfWork, PasswordHasher } from './accounts.ports.ts';
import type { GrantedSession, SessionGranter } from './session-granter.ts';

export interface RegisterUserCommand {
  readonly name: PersonName;
  readonly email: Email;
  readonly password: NewPassword;
}

interface Dependencies {
  readonly unitOfWork: AccountsUnitOfWork;
  readonly passwordHasher: PasswordHasher;
  readonly sessionGranter: SessionGranter;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

/** FR-01: crea la cuenta y la deja con la sesión abierta. */
export class RegisterUser {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ name, email, password }: RegisterUserCommand): Promise<GrantedSession> {
    const { unitOfWork, passwordHasher, sessionGranter, securityLog, clock, ids } = this.#deps;
    // El hash tarda a propósito, así que se calcula antes de abrir la transacción.
    const passwordHash = await passwordHasher.hash(password);
    const now = clock.now();
    const user: User = { id: ids.next() as UserId, name, email, passwordHash, createdAt: now };
    const session = openSession(ids.next() as SessionId, user.id, now);
    const refreshToken = sessionGranter.createRefreshToken(session.id, now);

    await unitOfWork.run(async ({ users, sessions }) => {
      await users.add(user);
      await sessions.add(session);
      await sessions.addToken(refreshToken.token);
    });

    securityLog.record({ event: 'account.registered', userId: user.id, sessionId: session.id });
    return sessionGranter.grant(user, session, refreshToken);
  }
}
