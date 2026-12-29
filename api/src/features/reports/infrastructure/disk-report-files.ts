import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReportFile, ReportFiles, ReportFormat } from '../application/reports.ports.ts';
import type { ReportId } from '../domain/report.ts';

// Un enlace en lugar del archivo podría llevar a cualquier parte del disco, y una tubería dejaría la lectura esperando
// para siempre. En Windows estas dos opciones no existen y valen cero.
const ONLY_A_REAL_FILE = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/** La carpeta donde el worker deja los archivos. La API solo puede leerla. */
export class DiskReportFiles implements ReportFiles {
  readonly #directory: string;

  constructor(directory: string) {
    this.#directory = directory;
  }

  /** La ruta sale solo del identificador del reporte, que ya se comprobó que es de la persona. */
  async open(id: ReportId, format: ReportFormat): Promise<ReportFile | undefined> {
    const file = await openIfExists(join(this.#directory, `${id}.${format}`));
    if (file === undefined) return undefined;
    try {
      const stats = await file.stat();
      if (!stats.isFile()) throw new Error('There is something else in the place of a report file');
      return { size: stats.size, content: file.createReadStream() };
    } catch (error) {
      await file.close();
      throw error;
    }
  }
}

async function openIfExists(path: string): Promise<FileHandle | undefined> {
  try {
    return await open(path, ONLY_A_REAL_FILE);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}
