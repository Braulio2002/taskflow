import type { FastifyInstance } from 'fastify';
import type { Database } from '../../core/database/database.ts';
import type { Authenticator } from '../../core/http/private-area.ts';
import { requireSameOrigin } from '../../core/http/same-origin.ts';
import { deriveKey } from '../../core/security/derive-key.ts';
import type { Clock } from '../../shared/application/clock.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';
import type { SecurityLog } from '../../shared/application/security-log.ts';
import { Authenticate } from './application/authenticate.use-case.ts';
import { RegisterUser } from './application/register-user.use-case.ts';
import { RenewSession } from './application/renew-session.use-case.ts';
import { SessionGranter } from './application/session-granter.ts';
import { SignIn } from './application/sign-in.use-case.ts';
import { SignOut } from './application/sign-out.use-case.ts';
import type { AccountsTables } from './infrastructure/accounts.tables.ts';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.ts';
import { HmacAttemptKeyFactory } from './infrastructure/hmac-attempt-key-factory.ts';
import { JwtAccessTokens } from './infrastructure/jwt-access-tokens.ts';
import { KyselyAccountsUnitOfWork } from './infrastructure/kysely-accounts-unit-of-work.ts';
import { RandomRefreshTokenFactory } from './infrastructure/random-refresh-token-factory.ts';
import { accountsRoutes } from './presentation/accounts.routes.ts';
import { RefreshCookie } from './presentation/refresh-cookie.ts';

export interface AccountsFeatureOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly securityLog: SecurityLog;
  readonly masterKey: Uint8Array;
  readonly publicOrigin: string;
}

/**
 * Conecta las piezas de la feature. Es el único archivo que conoce todas sus capas.
 * Devuelve cómo reconocer a una persona, que es lo que las demás rutas necesitan de aquí.
 */
export async function registerAccounts(
  server: FastifyInstance,
  options: AccountsFeatureOptions,
): Promise<Authenticator> {
  const { database, clock, ids, securityLog, masterKey, publicOrigin } = options;
  const unitOfWork = new KyselyAccountsUnitOfWork(database.$extendTables<AccountsTables>());
  const passwordHasher = await Argon2PasswordHasher.create();
  const refreshTokens = new RandomRefreshTokenFactory();
  const accessTokens = new JwtAccessTokens(deriveKey(masterKey, 'access-token'));
  const attemptKeys = new HmacAttemptKeyFactory(deriveKey(masterKey, 'sign-in-attempts'));
  const sessionGranter = new SessionGranter(accessTokens, refreshTokens);
  const shared = { unitOfWork, sessionGranter, securityLog, clock };

  await server.register(accountsRoutes, {
    prefix: '/api/v1',
    registerUser: new RegisterUser({ ...shared, passwordHasher, ids }),
    signIn: new SignIn({ ...shared, passwordHasher, attemptKeys, ids }),
    renewSession: new RenewSession({ ...shared, refreshTokens }),
    signOut: new SignOut({ unitOfWork, refreshTokens, securityLog, clock }),
    refreshCookie: new RefreshCookie(publicOrigin.startsWith('https:')),
    requireSameOrigin: requireSameOrigin(publicOrigin, securityLog),
  });

  const authenticate = new Authenticate({ accessTokens, securityLog, clock });
  return (accessToken) => authenticate.execute(accessToken);
}
