import type { Selectable } from 'kysely';
import { isUniqueViolation } from '../../../core/database/database-errors.ts';
import type { UserRepository } from '../application/accounts.ports.ts';
import { EmailAlreadyRegisteredError } from '../domain/accounts.errors.ts';
import type { Email } from '../domain/email.ts';
import type { PersonName } from '../domain/person-name.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { User } from '../domain/user.ts';
import type { AccountsDatabase, AccountsTables } from './accounts.tables.ts';

const COLUMNS = ['id', 'name', 'email', 'password_hash', 'created_at'] as const;

function toUser(row: Pick<Selectable<AccountsTables['users']>, (typeof COLUMNS)[number]>): User {
  return {
    id: row.id as UserId,
    name: row.name as PersonName,
    email: row.email as Email,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
  };
}

export class KyselyUserRepository implements UserRepository {
  readonly #database: AccountsDatabase;

  constructor(database: AccountsDatabase) {
    this.#database = database;
  }

  async add(user: User): Promise<void> {
    try {
      await this.#database
        .insertInto('users')
        .values({
          id: user.id,
          name: user.name,
          email: user.email,
          password_hash: user.passwordHash,
          created_at: user.createdAt,
          updated_at: user.createdAt,
        })
        .execute();
    } catch (error) {
      // Mirar antes si el correo existe no alcanza: dos registros a la vez no se verían. Decide la base.
      if (isUniqueViolation(error, 'users_email_key')) throw new EmailAlreadyRegisteredError();
      throw error;
    }
  }

  async findByEmail(email: Email): Promise<User | undefined> {
    const row = await this.#database.selectFrom('users').select(COLUMNS).where('email', '=', email).executeTakeFirst();
    return row && toUser(row);
  }

  async findById(id: UserId): Promise<User | undefined> {
    const row = await this.#database.selectFrom('users').select(COLUMNS).where('id', '=', id).executeTakeFirst();
    return row && toUser(row);
  }
}
