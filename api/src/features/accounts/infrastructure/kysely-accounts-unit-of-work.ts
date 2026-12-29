import type { AccountsStores, AccountsUnitOfWork } from '../application/accounts.ports.ts';
import type { AccountsDatabase } from './accounts.tables.ts';
import { KyselySessionRepository } from './kysely-session.repository.ts';
import { KyselySignInAttemptRepository } from './kysely-sign-in-attempt.repository.ts';
import { KyselyUserRepository } from './kysely-user.repository.ts';

export class KyselyAccountsUnitOfWork implements AccountsUnitOfWork {
  readonly #database: AccountsDatabase;

  constructor(database: AccountsDatabase) {
    this.#database = database;
  }

  run<Result>(work: (stores: AccountsStores) => Promise<Result>): Promise<Result> {
    return this.#database.transaction().execute((transaction) =>
      work({
        users: new KyselyUserRepository(transaction),
        sessions: new KyselySessionRepository(transaction),
        signInAttempts: new KyselySignInAttemptRepository(transaction),
      }),
    );
  }
}
