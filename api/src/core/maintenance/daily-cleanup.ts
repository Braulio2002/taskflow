import type { Clock } from '../../shared/application/clock.ts';
import { failureReason } from '../logging/failure-reason.ts';
import type { Logger } from '../logging/logger.ts';
import { pause } from '../time/backoff.ts';

const DAY_MS = 86_400_000;

/** Algo que se borra cuando pasa cierta cantidad de días. */
export interface Retention {
  readonly name: string;
  readonly days: number;
  /** Borra lo anterior a esa fecha, y dice cuánto era. Deja de borrar cuando se pide parar. */
  readonly deleteBefore: (limit: Date, stopping: AbortSignal) => Promise<number>;
}

interface Dependencies {
  readonly retentions: readonly Retention[];
  readonly clock: Clock;
  readonly logger: Logger;
}

/** Al arrancar y cada 24 horas. Si corre en varias copias de la API a la vez, la segunda no encuentra qué borrar. */
export class DailyCleanup {
  readonly #deps: Dependencies;
  readonly #stopping = new AbortController();
  #running: Promise<void> | undefined;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  start(): void {
    this.#running ??= this.#run();
  }

  async stop(): Promise<void> {
    this.#stopping.abort();
    await this.#running;
  }

  async #run(): Promise<void> {
    while (!this.#stopping.signal.aborted) {
      await this.#cleanEverything();
      await pause(DAY_MS, this.#stopping.signal);
    }
  }

  async #cleanEverything(): Promise<void> {
    for (const retention of this.#deps.retentions) {
      if (this.#stopping.signal.aborted) return;
      await this.#clean(retention);
    }
  }

  async #clean({ name, days, deleteBefore }: Retention): Promise<void> {
    const { clock, logger } = this.#deps;
    try {
      const deleted = await deleteBefore(new Date(clock.now().getTime() - days * DAY_MS), this.#stopping.signal);
      if (deleted > 0) logger.info({ retention: name, days, deleted }, 'old data deleted');
    } catch (error) {
      // Mañana se intenta otra vez, y lo que no se pueda borrar hoy sigue siendo viejo mañana.
      logger.error({ retention: name, reason: failureReason(error) }, 'could not delete old data');
    }
  }
}
