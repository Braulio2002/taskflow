import { parseEmail, type AccountDeletion } from '../features/accounts/index.ts';
import type { UserId } from '../shared/domain/user-id.ts';

interface Dialog {
  /** Lo que responde la persona. Vacío si la entrada se cerró. */
  readonly ask: (question: string) => Promise<string>;
  readonly say: (text: string) => void;
}

interface Dependencies extends Dialog {
  readonly accounts: AccountDeletion;
  readonly countTasks: (ownerId: UserId) => Promise<number>;
}

/** Pide el correo dos veces: la primera busca la cuenta y la segunda confirma que es esa. */
export async function deleteOnRequest({ ask, say, accounts, countTasks }: Dependencies): Promise<boolean> {
  const email = parseEmail(await ask('Correo de la cuenta: '));
  const account = email.ok ? await accounts.findAccount(email.value) : undefined;
  if (!email.ok || account === undefined) {
    say('No hay ninguna cuenta con ese correo. No se borró nada.');
    return false;
  }
  const tasks = await countTasks(account.id);
  say(`Cuenta de ${account.name}, con ${String(tasks)} tareas. El borrado no se puede deshacer.`);

  const confirmation = parseEmail(await ask('Escribe el correo otra vez para confirmar: '));
  if (!confirmation.ok || confirmation.value !== email.value) {
    say('Los correos no coinciden. No se borró nada.');
    return false;
  }
  const isDeleted = await accounts.deleteAccount.execute(account.id);
  say(isDeleted ? 'Cuenta borrada.' : 'La cuenta ya no existe.');
  return isDeleted;
}

/** Sin preguntas: borra otra vez las cuentas anotadas que un respaldo restaurado haya traído de vuelta. */
export async function repeatDeletions({ accounts, say }: Pick<Dependencies, 'accounts' | 'say'>): Promise<boolean> {
  const listed = await accounts.deletedAccounts();
  let deleted = 0;
  for (const userId of listed) if (await accounts.deleteAccount.execute(userId)) deleted += 1;
  say(`Cuentas en la lista: ${String(listed.length)}. Borradas ahora: ${String(deleted)}.`);
  return true;
}
