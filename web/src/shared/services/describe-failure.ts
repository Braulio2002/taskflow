import { sharedTexts } from '../constants/shared.texts.ts';
import { ApiError, isConnectionLost } from './api-error.ts';
import { toErrorCode } from './error-code.ts';

export interface FailureDescription {
  readonly text: string;
  /** Solo cuando el servidor puede tener algo registrado con ese código. */
  readonly errorCode?: string;
}

/** Convierte una falla en lo que se le dice a la persona. Quien la llama trata antes los casos propios de su pantalla. */
export function describeFailure(error: unknown): FailureDescription {
  const { failures } = sharedTexts;
  if (!(error instanceof ApiError)) {
    return { text: isConnectionLost(error) ? failures.noConnection : failures.unexpected };
  }

  const { failure } = error;
  if (failure.kind === 'no-connection') return { text: failures.noConnection };
  if (failure.kind === 'timeout') return { text: failures.timeout, errorCode: toErrorCode(failure.correlationId) };
  if (error.is('TOO_MANY_REQUESTS')) return { text: failures.tooManyRequests };
  return { text: failures.unexpected, errorCode: toErrorCode(failure.correlationId) };
}
