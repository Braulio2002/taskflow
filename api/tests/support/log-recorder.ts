import { createLogger, type Logger } from '../../src/core/logging/logger.ts';

export type LogLine = Record<string, string | number | object>;

/** Un registro real cuya salida queda en memoria, para revisar qué se escribió y qué no. */
export class LogRecorder {
  readonly logger: Logger;
  #text = '';

  constructor() {
    this.logger = createLogger('debug', {
      write: (line: string) => {
        this.#text += line;
      },
    });
  }

  get text(): string {
    return this.#text;
  }

  get lines(): LogLine[] {
    return this.#text
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as LogLine);
  }
}
