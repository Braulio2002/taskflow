import { pino, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';
import type { SecurityEvent, SecurityLog } from '../../shared/application/security-log.ts';
import type { Config } from '../config/config.ts';
import { requestContext } from './request-context.ts';

export type { Logger } from 'pino';

export function createLogger(level: Config['logLevel'], destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: 'api' },
      messageKey: 'message',
      errorKey: 'error',
      timestamp: stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      mixin: () => ({ ...requestContext.getStore() }),
    },
    destination,
  );
}

/** Los eventos de seguridad van con su propio canal, para poder guardarlos más tiempo y revisarlos aparte. */
export class LoggedSecurityEvents implements SecurityLog {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger.child({ channel: 'security' });
  }

  record({ event, ...details }: SecurityEvent): void {
    this.#logger.info(details, event);
  }
}
