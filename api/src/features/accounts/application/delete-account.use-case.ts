import type { Clock } from '../../../shared/application/clock.ts';
import type { SecurityLog } from '../../../shared/application/security-log.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { AccountDeletionUnitOfWork, DeletionJournal } from './accounts.ports.ts';

interface Dependencies {
  readonly unitOfWork: AccountDeletionUnitOfWork;
  readonly journal: DeletionJournal;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
}

/** Borra una cuenta a pedido de su dueño, con todo lo suyo, y avisa al worker para que borre su copia. */
export class DeleteAccount {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  /** Dice si había una cuenta que borrar. */
  async execute(userId: UserId): Promise<boolean> {
    const { unitOfWork, journal, securityLog, clock } = this.#deps;
    const isDeleted = await unitOfWork.run(userId, async ({ removal, events }) => {
      const now = clock.now();
      await removal.deleteEvents();
      await events.record({ type: 'account.deleted', taskId: null, data: {}, occurredAt: now });
      await removal.deleteAccount();
      // La anotación va antes de confirmar. El archivo y la base no se pueden guardar en un solo paso: si la
      // confirmación falla, sobra una línea de un borrado que la persona pidió. Al revés, un corte entre los dos
      // pasos dejaría un borrado sin anotar, y la cuenta volvería al restaurar un respaldo.
      await journal.add(userId, now);
    });
    if (isDeleted) securityLog.record({ event: 'account.deleted', userId });
    return isDeleted;
  }
}
