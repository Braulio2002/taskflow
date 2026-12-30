import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { UuidV7Generator } from '../core/ids/uuid-v7-generator.ts';
import { systemClock } from '../core/time/system-clock.ts';
import { createAccountDeletion } from '../features/accounts/index.ts';
import { countTasksOf } from '../features/tasks/index.ts';
import { deleteOnRequest, repeatDeletions } from './account-deletion-dialog.ts';
import { runCommand } from './command-runtime.ts';

/** En el volumen deleted_accounts, fuera de la base y de sus respaldos. */
const JOURNAL_PATH = '/deletions/accounts.log';

await runCommand(async ({ database, securityLog, say }) => {
  const { values } = parseArgs({ options: { repeat: { type: 'boolean', default: false } } });
  const ids = new UuidV7Generator(systemClock);
  const accounts = createAccountDeletion({
    database,
    clock: systemClock,
    ids,
    securityLog,
    journalPath: JOURNAL_PATH,
  });
  if (values.repeat) return repeatDeletions({ accounts, say });

  // Sirve igual con un teclado que con la entrada redirigida: las líneas que llegan juntas no se pierden.
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const ask = async (question: string): Promise<string> => {
    process.stdout.write(question);
    const line = await lines.next();
    return line.done === true ? '' : line.value;
  };
  try {
    return await deleteOnRequest({ ask, say, accounts, countTasks: (id) => countTasksOf(database, id) });
  } finally {
    input.close();
  }
});
