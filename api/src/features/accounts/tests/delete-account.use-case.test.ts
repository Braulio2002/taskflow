import { beforeEach, describe, expect, it } from 'vitest';
import type { NewEvent } from '../../../shared/application/event-recorder.ts';
import type { SecurityEvent } from '../../../shared/application/security-log.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { AccountDeletionStores, AccountDeletionUnitOfWork } from '../application/accounts.ports.ts';
import { DeleteAccount } from '../application/delete-account.use-case.ts';

const USER_ID = '01980f4e-5c00-7a10-8000-000000000001' as UserId;
const NOW = new Date('2026-12-28T14:55:07.250Z');

/** Anota cada paso en orden. Si el trabajo falla, no llega a «commit», como una transacción. */
class Recorded implements AccountDeletionUnitOfWork {
  readonly steps: string[] = [];
  readonly events: NewEvent[] = [];
  readonly securityEvents: SecurityEvent[] = [];
  hasAccount = true;
  journalFailure: Error | undefined;

  async run(_userId: UserId, work: (stores: AccountDeletionStores) => Promise<void>): Promise<boolean> {
    if (!this.hasAccount) return false;
    await work(this.#stores());
    this.steps.push('commit');
    return true;
  }

  useCase(): DeleteAccount {
    return new DeleteAccount({
      unitOfWork: this,
      journal: { add: (userId, deletedAt) => this.#write(`journal ${userId} ${deletedAt.toISOString()}`) },
      securityLog: {
        record: (event) => {
          this.securityEvents.push(event);
        },
      },
      clock: { now: () => NOW },
    });
  }

  #write(line: string): Promise<void> {
    if (this.journalFailure) return Promise.reject(this.journalFailure);
    return this.#step(line);
  }

  #step(step: string): Promise<void> {
    this.steps.push(step);
    return Promise.resolve();
  }

  #stores(): AccountDeletionStores {
    return {
      removal: {
        deleteEvents: () => this.#step('delete events'),
        deleteAccount: () => this.#step('delete account'),
      },
      events: {
        record: (event) => {
          this.events.push(event);
          return Promise.resolve(this.steps.push('record event'));
        },
      },
    };
  }
}

let recorded: Recorded;
beforeEach(() => {
  recorded = new Recorded();
});

describe('DeleteAccount', () => {
  it('drops the pending events before announcing the deletion, and writes it down before committing', async () => {
    await expect(recorded.useCase().execute(USER_ID)).resolves.toBe(true);

    expect(recorded.steps).toEqual([
      'delete events',
      'record event',
      'delete account',
      `journal ${USER_ID} ${NOW.toISOString()}`,
      'commit',
    ]);
    expect(recorded.events).toEqual([{ type: 'account.deleted', taskId: null, data: {}, occurredAt: NOW }]);
    expect(recorded.securityEvents).toEqual([{ event: 'account.deleted', userId: USER_ID }]);
  });

  it('does not commit a deletion that could not be written down', async () => {
    recorded.journalFailure = new Error('disk full');

    await expect(recorded.useCase().execute(USER_ID)).rejects.toThrow('disk full');

    expect(recorded.steps).not.toContain('commit');
    expect(recorded.securityEvents).toEqual([]);
  });

  it('does nothing when the account does not exist', async () => {
    recorded.hasAccount = false;

    await expect(recorded.useCase().execute(USER_ID)).resolves.toBe(false);

    expect(recorded.steps).toEqual([]);
    expect(recorded.securityEvents).toEqual([]);
  });
});
