import { DatabaseError } from 'pg';

const UNIQUE_VIOLATION = '23505';

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  return error instanceof DatabaseError && error.code === UNIQUE_VIOLATION && error.constraint === constraint;
}

// 08: conexión. 53: sin recursos, como demasiadas conexiones. 57P: el servidor se está apagando o arrancando.
// 57014 y 55P03: no terminó a tiempo, o no consiguió un bloqueo a tiempo. Los límites están en roles.sql.
const UNAVAILABLE_STATE = /^(?:08|53|57P|57014|55P03)/;
const NETWORK_FAILURES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ETIMEDOUT',
]);
// node-postgres no pone un código a estos tres: solo se reconocen por su mensaje.
const UNANSWERED = 'Query read timeout';
const DRIVER_FAILURES = ['timeout exceeded when trying to connect', 'Connection terminated', UNANSWERED];

/** La consulta salió y pasó `query_timeout` sin respuesta. */
export function isUnanswered(error: unknown): error is Error {
  return error instanceof Error && error.message === UNANSWERED;
}

/** ¿Falló porque la base no está disponible? Entonces no es un error del código, y reintentar tiene sentido. */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof DatabaseError) return UNAVAILABLE_STATE.test(error.code ?? '');
  const code = 'code' in error ? String(error.code) : '';
  return NETWORK_FAILURES.has(code) || DRIVER_FAILURES.some((message) => error.message.startsWith(message));
}
