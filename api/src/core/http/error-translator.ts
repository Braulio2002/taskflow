import { hasZodFastifySchemaValidationErrors, type ZodFastifySchemaValidationError } from 'fastify-type-provider-zod';
import { DomainError } from '../../shared/domain/domain-error.ts';
import { isDatabaseUnavailable } from '../database/database-errors.ts';
import {
  HttpProblemError,
  httpProblems,
  toProblem,
  type FieldError,
  type Problem,
  type ProblemCatalog,
} from './problem.ts';

export interface TranslatedError {
  readonly problem: Problem;
  readonly retryAfterSeconds?: number;
  /** Un error que nadie esperaba se registra completo. Los demás ya se explican solos. */
  readonly isUnexpected: boolean;
}

const RETRY_AFTER_OUTAGE_SECONDS = 5;

const FASTIFY_CODES: Readonly<Record<string, keyof typeof httpProblems>> = {
  FST_ERR_CTP_BODY_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
};

// Los códigos propios llegan en el mensaje. Cualquier otro mensaje es un texto de Zod, que no es parte del contrato.
const OWN_CODE = /^[A-Z][A-Z_]+$/;

function toFieldCode({ keyword, message = '' }: ZodFastifySchemaValidationError): string {
  if (OWN_CODE.test(message)) return message;
  if (keyword === 'invalid_type') return 'INVALID_TYPE';
  return keyword === 'unrecognized_keys' ? 'UNKNOWN_FIELD' : 'INVALID';
}

function toFieldErrors(issues: readonly ZodFastifySchemaValidationError[]): FieldError[] {
  return issues.flatMap((issue) => {
    const { keys } = issue.params;
    // Zod junta en un solo aviso todos los campos que sobran. Sin ruta, el problema es el cuerpo completo.
    const fields = Array.isArray(keys) ? keys.map(String) : [issue.instancePath.slice(1) || 'body'];
    return fields.map((field) => ({ field, code: toFieldCode(issue) }));
  });
}

/** Convierte cualquier error en la única forma que conoce quien usa la API. */
export class ErrorTranslator {
  readonly #catalog: ProblemCatalog;

  constructor(featureProblems: ProblemCatalog) {
    this.#catalog = { ...featureProblems, ...httpProblems };
  }

  translate(error: unknown, correlationId: string): TranslatedError {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const problem = toProblem('VALIDATION_FAILED', httpProblems.VALIDATION_FAILED, correlationId);
      return { problem: { ...problem, errors: toFieldErrors(error.validation) }, isUnexpected: false };
    }
    if (error instanceof DomainError) return this.#translateDomainError(error, correlationId);
    if (isDatabaseUnavailable(error)) {
      const problem = toProblem('SERVICE_UNAVAILABLE', httpProblems.SERVICE_UNAVAILABLE, correlationId);
      return { problem, retryAfterSeconds: RETRY_AFTER_OUTAGE_SECONDS, isUnexpected: true };
    }
    const code = codeOf(error);
    return { problem: toProblem(code, httpProblems[code], correlationId), isUnexpected: code === 'INTERNAL_ERROR' };
  }

  #translateDomainError(error: DomainError, correlationId: string): TranslatedError {
    const definition = this.#catalog[error.code];
    // Un error del dominio sin estado asignado es un olvido nuestro, no algo que la persona pueda corregir.
    if (definition === undefined) {
      return { problem: toProblem('INTERNAL_ERROR', httpProblems.INTERNAL_ERROR, correlationId), isUnexpected: true };
    }
    const problem = toProblem(error.code, definition, correlationId);
    const { retryAfterSeconds } = error;
    return { problem, isUnexpected: false, ...(retryAfterSeconds !== undefined && { retryAfterSeconds }) };
  }
}

function codeOf(error: unknown): keyof typeof httpProblems {
  if (error instanceof HttpProblemError) return error.code;
  if (!(error instanceof Error)) return 'INTERNAL_ERROR';
  const fastifyCode = 'code' in error ? FASTIFY_CODES[String(error.code)] : undefined;
  if (fastifyCode !== undefined) return fastifyCode;
  const isClientError = 'statusCode' in error && Number(error.statusCode) >= 400 && Number(error.statusCode) < 500;
  return isClientError ? 'MALFORMED_REQUEST' : 'INTERNAL_ERROR';
}
