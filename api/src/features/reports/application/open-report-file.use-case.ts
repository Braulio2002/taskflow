import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Report, ReportId } from '../domain/report.ts';
import { ReportFileGoneError, ReportNotFoundError, ReportNotReadyError } from '../domain/reports.errors.ts';
import type { ReportFile, ReportFiles, ReportFormat, ReportReader } from './reports.ports.ts';

interface Dependencies {
  readonly reader: ReportReader;
  readonly files: ReportFiles;
}

/** FR-17: el archivo de un reporte propio que ya está listo. */
export class OpenReportFile {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(ownerId: UserId, id: ReportId, format: ReportFormat): Promise<{ report: Report; file: ReportFile }> {
    const { reader, files } = this.#deps;
    const report = await reader.find(ownerId, id);
    if (report === undefined) throw new ReportNotFoundError();
    if (report.status !== 'ready') throw new ReportNotReadyError();
    const file = await files.open(id, format);
    if (file === undefined) throw new ReportFileGoneError();
    return { report, file };
  }
}
