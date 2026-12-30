import { failureReason } from '../logging/failure-reason.ts';
import type { Logger } from '../logging/logger.ts';
import { pause } from '../time/backoff.ts';

interface Limits {
  readonly logger: Logger;
  readonly limitMs: number;
}

/**
 * Una fuente de datos que puede estar caída. Se la espera un tiempo corto, y mientras una lectura no termina los
 * pedidos siguientes esperan esa misma: así no se amontonan consultas contra algo que no contesta.
 */
export class LimitedSource<Value> {
  readonly #name: string;
  readonly #read: () => Promise<Value>;
  readonly #limits: Limits;
  #inFlight: Promise<Value> | undefined;
  #isFailing = false;

  constructor(name: string, read: () => Promise<Value>, limits: Limits) {
    this.#name = name;
    this.#read = read;
    this.#limits = limits;
  }

  /** `undefined` si no se pudo leer. */
  async read(): Promise<Value | undefined> {
    const { logger } = this.#limits;
    try {
      const value = await this.#withinLimit();
      if (this.#isFailing) logger.info({ source: this.#name }, 'metrics can be read again');
      this.#isFailing = false;
      return value;
    } catch (error) {
      // Una caída larga se avisa una vez, y no cada vez que se piden las métricas.
      const level = this.#isFailing ? 'debug' : 'warn';
      this.#isFailing = true;
      logger[level]({ source: this.#name, reason: failureReason(error) }, 'metrics are missing: cannot read');
      return undefined;
    }
  }

  async #withinLimit(): Promise<Value> {
    this.#inFlight ??= this.#read().finally(() => {
      this.#inFlight = undefined;
    });
    const done = new AbortController();
    const late = pause(this.#limits.limitMs, done.signal).then(() => {
      throw new Error('It did not answer in time');
    });
    try {
      return await Promise.race([this.#inFlight, late]);
    } finally {
      done.abort();
    }
  }
}
