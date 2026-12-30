import type { Database } from '../../../core/database/database.ts';
import { KyselyEventRecorder } from '../../../core/outbox/kysely-event-recorder.ts';
import type { OutboxTables } from '../../../core/outbox/outbox.tables.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import { UnauthenticatedError } from '../../../shared/domain/unauthenticated.error.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type {
  AccountDeletionStores,
  AccountDeletionUnitOfWork,
  AccountRemoval,
} from '../application/accounts.ports.ts';
import type { AccountsTables } from './accounts.tables.ts';

export class KyselyAccountDeletionUnitOfWork implements AccountDeletionUnitOfWork {
  readonly #database: Database;
  readonly #ids: IdGenerator;

  constructor(database: Database, ids: IdGenerator) {
    this.#database = database;
    this.#ids = ids;
  }

  run(userId: UserId, work: (stores: AccountDeletionStores) => Promise<void>): Promise<boolean> {
    return this.#database.transaction().execute(async (transaction) => {
      let events: KyselyEventRecorder;
      try {
        events = await KyselyEventRecorder.lockOwner(transaction, userId, this.#ids);
      } catch (error) {
        // El turno de la persona no se puede tomar porque su cuenta ya no existe.
        if (error instanceof UnauthenticatedError) return false;
        throw error;
      }
      await work({ removal: removalOf(transaction, userId), events });
      return true;
    });
  }
}

function removalOf(transaction: Database, userId: UserId): AccountRemoval {
  return {
    async deleteEvents() {
      // La tabla de salida no tiene clave foránea: no se borra sola con la cuenta.
      await transaction
        .$extendTables<OutboxTables>()
        .deleteFrom('outbox_events')
        .where('user_id', '=', userId)
        .execute();
    },
    async deleteAccount() {
      await transaction.$extendTables<AccountsTables>().deleteFrom('users').where('id', '=', userId).execute();
    },
  };
}
