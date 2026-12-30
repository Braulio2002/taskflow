import type { FastifyInstance } from 'fastify';
import type { Database } from '../../core/database/database.ts';
import type { Authenticator } from '../../core/http/private-area.ts';
import { requireSameOrigin } from '../../core/http/same-origin.ts';
import type { Clock } from '../../shared/application/clock.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';
import type { SecurityLog } from '../../shared/application/security-log.ts';
import type { UserId } from '../../shared/domain/user-id.ts';
import { Authenticate } from './application/authenticate.use-case.ts';
import { DeleteAccount } from './application/delete-account.use-case.ts';
import { RegisterUser } from './application/register-user.use-case.ts';
import { RenewSession } from './application/renew-session.use-case.ts';
import { SessionGranter } from './application/session-granter.ts';
import { SignIn } from './application/sign-in.use-case.ts';
import { SignOut } from './application/sign-out.use-case.ts';
import type { Email } from './domain/email.ts';
import type { PersonName } from './domain/person-name.ts';
import type { AccountsTables } from './infrastructure/accounts.tables.ts';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.ts';
import { deriveKey } from './infrastructure/derive-key.ts';
import { FileDeletionJournal } from './infrastructure/file-deletion-journal.ts';
import { HmacAttemptKeyFactory } from './infrastructure/hmac-attempt-key-factory.ts';
import { JwtAccessTokens } from './infrastructure/jwt-access-tokens.ts';
import { KyselyAccountDeletionUnitOfWork } from './infrastructure/kysely-account-deletion-unit-of-work.ts';
import { KyselyAccountsUnitOfWork } from './infrastructure/kysely-accounts-unit-of-work.ts';
import { KyselyUserRepository } from './infrastructure/kysely-user.repository.ts';
import { RandomRefreshTokenFactory } from './infrastructure/random-refresh-token-factory.ts';
import { accountsRoutes } from './presentation/accounts.routes.ts';
import { RefreshCookie } from './presentation/refresh-cookie.ts';

interface SharedOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly securityLog: SecurityLog;
}

interface SessionOptions extends SharedOptions {
  readonly masterKey: Uint8Array;
}

export interface AccountsFeatureOptions extends SessionOptions {
  readonly publicOrigin: string;
}

/** Las piezas que comparten los casos de uso que abren o renuevan una sesión. */
async function connectSessions({ database, clock, ids, securityLog, masterKey }: SessionOptions) {
  const unitOfWork = new KyselyAccountsUnitOfWork(database.$extendTables<AccountsTables>());
  const passwordHasher = await Argon2PasswordHasher.create();
  const refreshTokens = new RandomRefreshTokenFactory();
  const accessTokens = new JwtAccessTokens(deriveKey(masterKey, 'access-token'));
  const sessionGranter = new SessionGranter(accessTokens, refreshTokens);
  const shared = { unitOfWork, sessionGranter, securityLog, clock };
  const registerUser = new RegisterUser({ ...shared, passwordHasher, ids });
  return { shared, registerUser, passwordHasher, refreshTokens, accessTokens };
}

/**
 * Conecta las piezas de la feature. Es el único archivo que conoce todas sus capas.
 * Devuelve cómo reconocer a una persona, que es lo que las demás rutas necesitan de aquí.
 */
export async function registerAccounts(
  server: FastifyInstance,
  options: AccountsFeatureOptions,
): Promise<Authenticator> {
  const { clock, ids, securityLog, masterKey, publicOrigin } = options;
  const { shared, registerUser, passwordHasher, refreshTokens, accessTokens } = await connectSessions(options);
  const attemptKeys = new HmacAttemptKeyFactory(deriveKey(masterKey, 'sign-in-attempts'));
  const { unitOfWork } = shared;

  await server.register(accountsRoutes, {
    prefix: '/api/v1',
    registerUser,
    signIn: new SignIn({ ...shared, passwordHasher, attemptKeys, ids }),
    renewSession: new RenewSession({ ...shared, refreshTokens }),
    signOut: new SignOut({ unitOfWork, refreshTokens, securityLog, clock }),
    refreshCookie: new RefreshCookie(publicOrigin.startsWith('https:')),
    requireSameOrigin: requireSameOrigin(publicOrigin, securityLog),
  });

  const authenticate = new Authenticate({ accessTokens, securityLog, clock });
  return (accessToken) => authenticate.execute(accessToken);
}

/** El registro sin las rutas, para las tareas que se ejecutan a mano. */
export async function createUserRegistration(options: SessionOptions): Promise<RegisterUser> {
  return (await connectSessions(options)).registerUser;
}

export interface AccountDeletion {
  findAccount(email: Email): Promise<{ readonly id: UserId; readonly name: PersonName } | undefined>;
  readonly deleteAccount: DeleteAccount;
  /** Las cuentas que ya se borraron alguna vez. */
  deletedAccounts(): Promise<readonly UserId[]>;
}

/** Borrar una cuenta no tiene ruta: lo hace quien opera el sistema, cuando su dueño lo pide. */
export function createAccountDeletion(options: SharedOptions & { readonly journalPath: string }): AccountDeletion {
  const { database, clock, ids, securityLog, journalPath } = options;
  const users = new KyselyUserRepository(database.$extendTables<AccountsTables>());
  const journal = new FileDeletionJournal(journalPath);
  const unitOfWork = new KyselyAccountDeletionUnitOfWork(database, ids);
  return {
    findAccount: (email) => users.findByEmail(email),
    deleteAccount: new DeleteAccount({ unitOfWork, journal, securityLog, clock }),
    deletedAccounts: () => journal.list(),
  };
}
