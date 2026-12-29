import type { EventRecorder, JsonObject } from '../../../shared/application/event-recorder.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Report, ReportId } from '../domain/report.ts';

/** Los reportes de la persona que abrió la unidad de trabajo. */
export interface ReportRepository {
  find(id: ReportId): Promise<Report | undefined>;
  /** El que está en marcha. La base impide que haya dos (BR-07). */
  findInProgress(): Promise<Report | undefined>;
  /** Cuándo se pidió cada uno desde una hora, del más antiguo al más nuevo. */
  requestTimesSince(since: Date): Promise<readonly Date[]>;
  add(report: Report): Promise<void>;
  update(report: Report): Promise<void>;
}

/** Las tareas de la persona, como las necesita el worker. */
interface SnapshotSource {
  count(): Promise<number>;
  /** De a tantas como se pida, en un orden fijo. */
  parts(size: number): AsyncIterable<readonly JsonObject[]>;
}

export interface ReportsStores {
  readonly reports: ReportRepository;
  readonly snapshot: SnapshotSource;
  readonly events: EventRecorder;
}

export interface ReportsUnitOfWork {
  /** Todo o nada, y con la persona bloqueada: mientras tanto sus tareas no cambian (ADR 0003). */
  run<Result>(ownerId: UserId, work: (stores: ReportsStores) => Promise<Result>): Promise<Result>;
}

export interface ReportReader {
  find(ownerId: UserId, id: ReportId): Promise<Report | undefined>;
  /** Del más nuevo al más antiguo. */
  latest(ownerId: UserId, limit: number): Promise<readonly Report[]>;
  /** BR-06: cuántas tareas distintas cambiaron después de ese número. */
  countChangedTasks(ownerId: UserId, afterSequence: number): Promise<number>;
}

export const REPORT_FORMATS = ['csv', 'json'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** Un archivo abierto. Se cierra solo al terminar de leerlo; si nadie lo va a leer, hay que cerrarlo con `destroy`. */
export interface ReportFile {
  readonly size: number;
  readonly content: AsyncIterable<Uint8Array> & { destroy(): void };
}

export interface ReportFiles {
  open(id: ReportId, format: ReportFormat): Promise<ReportFile | undefined>;
}
