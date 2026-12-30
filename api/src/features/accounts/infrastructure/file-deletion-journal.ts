import { appendFile, readFile } from 'node:fs/promises';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { DeletionJournal } from '../application/accounts.ports.ts';

// Una línea por cuenta: la fecha, un espacio y su identificador. Sin correo ni nombre.
const LINE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export class FileDeletionJournal implements DeletionJournal {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async add(userId: UserId, deletedAt: Date): Promise<void> {
    const listed = await this.#read();
    if (listed?.includes(userId)) return;
    // `flush` espera a que la línea llegue al disco: recién entonces se confirma el borrado.
    await appendFile(this.#path, `${deletedAt.toISOString()} ${userId}\n`, { flush: true, mode: 0o600 });
  }

  /** Falla si la lista no existe: tomarla por vacía dejaría vivas, y sin aviso, las cuentas que trajo un respaldo. */
  async list(): Promise<UserId[]> {
    const listed = await this.#read();
    if (listed) return listed;
    throw new Error(
      `There is no list of deleted accounts. Put its copy back at ${this.#path}. ` +
        'If no account was ever deleted, there is nothing to repeat',
    );
  }

  /** Una línea que no se entiende detiene todo: saltarla podría dejar viva una cuenta que se pidió borrar. */
  async #read(): Promise<UserId[] | undefined> {
    const lines = (await this.#readText())?.split('\n').filter(Boolean);
    return lines?.map((line, index) => {
      const userId = LINE.exec(line)?.[1];
      if (userId === undefined) throw new Error(`Invalid line ${String(index + 1)} in ${this.#path}`);
      return userId as UserId;
    });
  }

  async #readText(): Promise<string | undefined> {
    try {
      return await readFile(this.#path, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    }
  }
}
