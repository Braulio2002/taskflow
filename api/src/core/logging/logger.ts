import { pino, stdSerializers, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';
import type { SecurityEvent, SecurityLog } from '../../shared/application/security-log.ts';
import type { Config } from '../config/config.ts';
import { requestContext } from './request-context.ts';

export type { Logger } from 'pino';

/** Solo lo que sirve para encontrar la causa. En los errores de PostgreSQL, `detail` trae la fila, con sus títulos. */
function serializeError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const { type, message, stack } = stdSerializers.err(error);
  const { code, constraint } = error as { code?: string; constraint?: string };
  return { type, message, stack, code, constraint };
}

export function createLogger(level: Config['logLevel'], destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: 'api' },
      messageKey: 'message',
      errorKey: 'error',
      serializers: { error: serializeError },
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
