/** El único formato de error de la API: Problem Details (RFC 9457) con un código estable. */
export interface Problem {
  type: string;
  /** Resumen para quien programa. La web muestra su propio texto. */
  title: string;
  status: number;
  code: string;
  /** Une este error con los registros. La pantalla muestra su inicio. */
  correlationId: string;
  /** Los campos con problema, solo en `VALIDATION_FAILED`. */
  errors?: FieldError[] | undefined;
}

export interface FieldError {
  field: string;
  code: string;
}

export interface ProblemDefinition {
  readonly status: number;
  readonly title: string;
}

/** Cada feature trae los suyos y dice con qué estado HTTP responde cada error de su dominio. */
export type ProblemCatalog = Readonly<Record<string, ProblemDefinition>>;

export const httpProblems = {
  MALFORMED_REQUEST: { status: 400, title: 'The request could not be read' },
  CROSS_SITE_REQUEST: { status: 403, title: 'The request came from another site' },
  ROUTE_NOT_FOUND: { status: 404, title: 'There is nothing at this address' },
  PAYLOAD_TOO_LARGE: { status: 413, title: 'The request is too large' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, title: 'The request must be JSON' },
  VALIDATION_FAILED: { status: 422, title: 'Some fields are not valid' },
  // Lo responde el proxy, con este mismo formato.
  TOO_MANY_REQUESTS: { status: 429, title: 'Too many requests in a short time' },
  INTERNAL_ERROR: { status: 500, title: 'Something failed on the server' },
  SERVICE_UNAVAILABLE: { status: 503, title: 'The service is not available right now' },
} as const satisfies ProblemCatalog;

export type HttpProblemCode = keyof typeof httpProblems;

/** Un error que nace en el servidor HTTP y no en el dominio. */
export class HttpProblemError extends Error {
  readonly code: HttpProblemCode;

  constructor(code: HttpProblemCode) {
    super(httpProblems[code].title);
    this.name = 'HttpProblemError';
    this.code = code;
  }
}

export function toProblem(code: string, { status, title }: ProblemDefinition, correlationId: string): Problem {
  return {
    type: `urn:taskflow:problem:${code.toLowerCase().replaceAll('_', '-')}`,
    title,
    status,
    code,
    correlationId,
  };
}
