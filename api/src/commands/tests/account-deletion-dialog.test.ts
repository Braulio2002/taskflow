import { beforeEach, describe, expect, it } from 'vitest';
import type { AccountDeletion } from '../../features/accounts/index.ts';
import { deleteOnRequest, repeatDeletions } from '../account-deletion-dialog.ts';

type Account = NonNullable<Awaited<ReturnType<AccountDeletion['findAccount']>>>;

const ACCOUNT = { id: 'one', name: 'Marisol Quispe' } as Account;

let said: string[];
let deleted: string[];
beforeEach(() => {
  said = [];
  deleted = [];
});

const say = (text: string): void => {
  said.push(text);
};

const accounts = {
  findAccount: (email: string) => Promise.resolve(email === 'marisol@example.com' ? ACCOUNT : undefined),
  deleteAccount: {
    execute: (id: string) => {
      const isThere = id !== 'gone' && !deleted.includes(id);
      if (isThere) deleted.push(id);
      return Promise.resolve(isThere);
    },
  },
  deletedAccounts: () => Promise.resolve(['one', 'gone']),
} as unknown as AccountDeletion;

const run = (...typed: string[]): Promise<boolean> =>
  deleteOnRequest({
    ask: () => Promise.resolve(typed.shift() ?? ''),
    say,
    accounts,
    countTasks: () => Promise.resolve(24),
  });

describe('deleteOnRequest', () => {
  it('shows the name and the number of tasks, and deletes after the address is typed again', async () => {
    await expect(run('Marisol@example.com ', 'marisol@example.com')).resolves.toBe(true);

    expect(deleted).toEqual(['one']);
    expect(said).toEqual([
      'Cuenta de Marisol Quispe, con 24 tareas. El borrado no se puede deshacer.',
      'Cuenta borrada.',
    ]);
  });

  it.each([
    ['the confirmation is another address', ['marisol@example.com', 'otra@example.com']],
    ['the input closes before the confirmation', ['marisol@example.com']],
    ['no account has that address', ['nadie@example.com']],
    ['the text is not an address', ['marisol']],
  ])('deletes nothing when %s', async (_case, typed) => {
    await expect(run(...typed)).resolves.toBe(false);

    expect(deleted).toEqual([]);
    expect(said.at(-1)).toContain('No se borró nada.');
  });
});

describe('repeatDeletions', () => {
  it('deletes the listed accounts that exist, without asking', async () => {
    await expect(repeatDeletions({ accounts, say })).resolves.toBe(true);

    expect(deleted).toEqual(['one']);
    expect(said).toEqual(['Cuentas en la lista: 2. Borradas ahora: 1.']);
  });

  it('fails without announcing a result when there is no list', async () => {
    const withoutList: AccountDeletion = {
      ...accounts,
      deletedAccounts: () => Promise.reject(new Error('There is no list of deleted accounts')),
    };

    await expect(repeatDeletions({ accounts: withoutList, say })).rejects.toThrow('There is no list');

    expect(deleted).toEqual([]);
    expect(said).toEqual([]);
  });
});
