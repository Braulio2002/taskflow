import { z } from 'zod';

/** El único formato de error de la API: Problem Details (RFC 9457) con un código estable. */
const problemSchema = z
  .object({
    type: z
      .string()
      .meta({ description: 'Identificador del tipo de error', example: 'urn:taskflow:problem:invalid-credentials' }),
    title: z.string().meta({ description: 'Resumen para quien programa. La web muestra su propio texto' }),
    status: z.int().min(400).max(599),
    code: z.string().meta({ description: 'Código estable: es el dato que se compara', example: 'INVALID_CREDENTIALS' }),
    correlationId: z.uuid().meta({ description: 'Une este error con los registros. La pantalla muestra su inicio' }),
    errors: z
      .array(z.object({ field: z.string(), code: z.string() }))
      .optional()
      .meta({ description: 'Los campos con problema, solo en VALIDATION_FAILED' }),
  })
  .meta({ id: 'Problem' });

export type Problem = z.infer<typeof problemSchema>;
export type FieldError = NonNullable<Problem['errors']>[number];

export interface ProblemDefinition {
  readonly status: number;
  readonly title: string;
}

/** Cada feature trae los suyos y dice con qué estado HTTP responde cada error de su dominio. */
export type ProblemCatalog = Readonly<Record<string, ProblemDefinition>>;

export const httpProblems = {
  MALFORMED_REQUEST: { status: 400, title: 'The request could not be read' },
  UNAUTHENTICATED: { status: 401, title: 'A valid access token is required' },
  CROSS_SITE_REQUEST: { status: 403, title: 'The request came from another site' },
  ROUTE_NOT_FOUND: { status: 404, title: 'There is nothing at this address' },
  PAYLOAD_TOO_LARGE: { status: 413, title: 'The request is too large' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, title: 'The request must be JSON' },
  VALIDATION_FAILED: { status: 422, title: 'Some fields are not valid' },
  // También lo responde el proxy, con este mismo formato.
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

/** Los errores que puede dar cualquier ruta, para documentarlos en el contrato. */
export const commonProblems = {
  TOO_MANY_REQUESTS: httpProblems.TOO_MANY_REQUESTS,
  INTERNAL_ERROR: httpProblems.INTERNAL_ERROR,
  SERVICE_UNAVAILABLE: httpProblems.SERVICE_UNAVAILABLE,
};

/** Los que además puede dar una ruta que recibe datos. */
export const inputProblems = {
  MALFORMED_REQUEST: httpProblems.MALFORMED_REQUEST,
  PAYLOAD_TOO_LARGE: httpProblems.PAYLOAD_TOO_LARGE,
  UNSUPPORTED_MEDIA_TYPE: httpProblems.UNSUPPORTED_MEDIA_TYPE,
  VALIDATION_FAILED: httpProblems.VALIDATION_FAILED,
};

interface ProblemResponse {
  description: string;
  content: { 'application/problem+json': { schema: typeof problemSchema } };
}

/** Las respuestas de error de una ruta para el contrato: cada estado, con los códigos que lo pueden causar. */
export function problemResponses<const Problems extends ProblemCatalog>(
  problems: Problems,
): Record<Problems[keyof Problems]['status'], ProblemResponse> {
  const responses: Record<number, ProblemResponse> = {};
  for (const [code, { status, title }] of Object.entries(problems)) {
    const previous = responses[status]?.description;
    responses[status] = {
      description: [previous, `\`${code}\`: ${title}.`].filter(Boolean).join(' '),
      content: { 'application/problem+json': { schema: problemSchema } },
    };
  }
  return responses;
}

/** Una respuesta correcta con su descripción. Sin ella, el contrato diría «Default Response». */
export function jsonResponse<Schema extends z.ZodType>(
  description: string,
  schema: Schema,
): { description: string; content: { 'application/json': { schema: Schema } } } {
  return { description, content: { 'application/json': { schema } } };
}
