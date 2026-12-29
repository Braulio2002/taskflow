import type { SignInAttemptRepository } from '../application/accounts.ports.ts';
import { ATTEMPTS_WINDOW_MS, type SignInAttempts } from '../domain/sign-in-attempts.ts';
import type { AccountsDatabase } from './accounts.tables.ts';

export class KyselySignInAttemptRepository implements SignInAttemptRepository {
  readonly #database: AccountsDatabase;

  constructor(database: AccountsDatabase) {
    this.#database = database;
  }

  async add(key: Uint8Array, now: Date): Promise<SignInAttempts> {
    const windowStart = new Date(now.getTime() - ATTEMPTS_WINDOW_MS);
    const row = await this.#database
      .insertInto('sign_in_attempts')
      .values({ attempt_key: key, failures: 1, window_started_at: now })
      .onConflict((conflict) =>
        conflict.column('attempt_key').doUpdateSet((eb) => {
          const hasExpired = eb('sign_in_attempts.window_started_at', '<=', windowStart);
          return {
            failures: eb
              .case()
              .when(hasExpired)
              .then(1)
              .else(eb('sign_in_attempts.failures', '+', 1))
              .end(),
            window_started_at: eb
              .case()
              .when(hasExpired)
              .then(now)
              .else(eb.ref('sign_in_attempts.window_started_at'))
              .end(),
          };
        }),
      )
      .returning(['failures', 'window_started_at'])
      .executeTakeFirstOrThrow();
    return { count: row.failures, windowStartedAt: row.window_started_at };
  }

  async clear(key: Uint8Array): Promise<void> {
    await this.#database.deleteFrom('sign_in_attempts').where('attempt_key', '=', key).execute();
  }
}
