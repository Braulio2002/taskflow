import type { Clock } from '../../../shared/application/clock.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import { InvalidCredentialsError, TooManyAttemptsError } from '../domain/accounts.errors.ts';
import type { Email } from '../domain/email.ts';
import { normalizeText } from '../../../shared/domain/text.ts';
import { openSession, type SessionId } from '../domain/session.ts';
import { areAttemptsExhausted, secondsUntilNextAttempt } from '../domain/sign-in-attempts.ts';
import type { User } from '../domain/user.ts';
import type { AccountsUnitOfWork, AttemptKeyFactory, PasswordHasher } from './accounts.ports.ts';
import type { GrantedSession, SessionGranter } from './session-granter.ts';

export interface SignInCommand {
  readonly email: Email;
  readonly password: string;
  readonly clientAddress: string;
}

interface Dependencies {
  readonly unitOfWork: AccountsUnitOfWork;
  readonly passwordHasher: PasswordHasher;
  readonly attemptKeys: AttemptKeyFactory;
  readonly sessionGranter: SessionGranter;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

/** FR-02 y FR-03: ingresa con el correo y la contraseña, y frena a quien prueba muchas. */
export class SignIn {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ email, password, clientAddress }: SignInCommand): Promise<GrantedSession> {
    const { unitOfWork, passwordHasher, attemptKeys, securityLog, clock } = this.#deps;
    const attemptKey = attemptKeys.create(email, clientAddress);
    const now = clock.now();

    // El intento se cuenta antes de revisar la contraseña: si no, muchos a la vez pasarían antes de contarse.
    const { attempts, user } = await unitOfWork.run(async ({ signInAttempts, users }) => ({
      attempts: await signInAttempts.add(attemptKey, now),
      user: await users.findByEmail(email),
    }));
    if (areAttemptsExhausted(attempts)) {
      securityLog.record({ event: 'sign-in.blocked', ...(user && { userId: user.id }) });
      throw new TooManyAttemptsError(secondsUntilNextAttempt(attempts, now));
    }

    const isMatch = await passwordHasher.matches(normalizeText(password), user?.passwordHash);
    if (user === undefined || !isMatch) {
      securityLog.record({ event: 'sign-in.failed', ...(user && { userId: user.id }) });
      throw new InvalidCredentialsError();
    }
    return this.#openSession(user, attemptKey);
  }

  async #openSession(user: User, attemptKey: Uint8Array): Promise<GrantedSession> {
    const { unitOfWork, sessionGranter, securityLog, clock, ids } = this.#deps;
    const now = clock.now();
    const session = openSession(ids.next() as SessionId, user.id, now);
    const refreshToken = sessionGranter.createRefreshToken(session.id, now);

    await unitOfWork.run(async ({ sessions, signInAttempts }) => {
      await signInAttempts.clear(attemptKey);
      await sessions.add(session);
      await sessions.addToken(refreshToken.token);
    });

    securityLog.record({ event: 'sign-in.succeeded', userId: user.id, sessionId: session.id });
    return sessionGranter.grant(user, session, refreshToken);
  }
}
