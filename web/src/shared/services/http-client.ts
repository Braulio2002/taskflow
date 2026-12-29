import * as z from 'zod/mini';
import { ApiError, type ApiFailure } from './api-error.ts';

const TIMEOUT_MS = 10_000;

const problemSchema = z.object({
  code: z.string(),
  correlationId: z.string(),
  errors: z._default(z.array(z.object({ field: z.string(), code: z.string() })), []),
});

export interface ApiRequest<Schema extends z.ZodMiniType> {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly body?: object;
  /** La forma de la respuesta correcta. Con `z.undefined()`, una respuesta sin contenido. */
  readonly schema: Schema;
  readonly accessToken?: string | undefined;
  /** La misma en cada reintento de un envío, para que la API lo haga una sola vez. */
  readonly idempotencyKey?: string;
  /** Para dejar de esperar una respuesta que ya no hace falta. */
  readonly signal?: AbortSignal | undefined;
}

/** Pide algo a la API. Devuelve una respuesta ya validada o falla con un `ApiError`, nunca con otra cosa. */
export async function requestApi<Schema extends z.ZodMiniType>(request: ApiRequest<Schema>): Promise<z.infer<Schema>> {
  const correlationId = crypto.randomUUID();
  const response = await send(request, correlationId);
  if (!response.ok) throw await toApiError(response, correlationId);

  const parsed = request.schema.safeParse(await readJson(response, correlationId));
  if (!parsed.success) throw new ApiError({ kind: 'unexpected-response', correlationId });
  return parsed.data;
}

async function send(request: ApiRequest<z.ZodMiniType>, correlationId: string): Promise<Response> {
  const { method, path, body, signal } = request;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    return await fetch(`/api/v1${path}`, {
      method,
      headers: headersOf(request, correlationId),
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new ApiError(toConnectionFailure(error, correlationId));
  }
}

function headersOf({ body, accessToken, idempotencyKey }: ApiRequest<z.ZodMiniType>, correlationId: string) {
  return {
    'x-correlation-id': correlationId,
    ...(body && { 'content-type': 'application/json' }),
    ...(accessToken !== undefined && { authorization: `Bearer ${accessToken}` }),
    ...(idempotencyKey !== undefined && { 'idempotency-key': idempotencyKey }),
  };
}

function toConnectionFailure(error: unknown, correlationId: string): ApiFailure {
  const isTimeout = error instanceof DOMException && error.name === 'TimeoutError';
  return isTimeout ? { kind: 'timeout', correlationId } : { kind: 'no-connection' };
}

/** La conexión también puede cortarse a mitad de la respuesta. Eso no es lo mismo que una respuesta mal escrita. */
async function readJson(response: Response, correlationId: string): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throw new ApiError(toConnectionFailure(error, correlationId));
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // sin contenido, o no es JSON: el esquema de cada respuesta decide si faltan datos
  }
}

async function toApiError(response: Response, correlationId: string): Promise<ApiError> {
  const problem = problemSchema.safeParse(await readJson(response, correlationId));
  return new ApiError({
    kind: 'problem',
    status: response.status,
    code: problem.data?.code ?? 'UNKNOWN',
    correlationId: problem.data?.correlationId ?? correlationId,
    fields: problem.data?.errors ?? [],
    retryAfterSeconds: Number(response.headers.get('retry-after') ?? 0),
  });
}
