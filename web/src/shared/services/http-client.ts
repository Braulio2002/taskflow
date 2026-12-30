import * as z from 'zod/mini';
import { ApiError, type ApiFailure } from './api-error.ts';

const TIMEOUT_MS = 10_000;
/** El tiempo corre hasta que el archivo llega completo, y puede ser grande o la conexión lenta. */
const FILE_TIMEOUT_MS = 60_000;

const problemSchema = z.object({
  code: z.string(),
  /** Falta cuando rechaza un cortafuegos, que no puede copiarlo. Vale el que se envió. */
  correlationId: z.optional(z.string()),
  errors: z._default(z.array(z.object({ field: z.string(), code: z.string() })), []),
});

export interface ApiCall {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly body?: object;
  readonly accessToken?: string | undefined;
  /** La misma en cada reintento de un envío, para que la API lo haga una sola vez. */
  readonly idempotencyKey?: string;
  /** Para dejar de esperar una respuesta que ya no hace falta. */
  readonly signal?: AbortSignal | undefined;
}

export interface ApiRequest<Schema extends z.ZodMiniType> extends ApiCall {
  /** La forma de la respuesta correcta. Con `z.undefined()`, una respuesta sin contenido. */
  readonly schema: Schema;
}

export interface ApiFile {
  readonly name: string;
  readonly content: Blob;
}

/** Pide algo a la API. Devuelve una respuesta ya validada o falla con un `ApiError`, nunca con otra cosa. */
export async function requestApi<Schema extends z.ZodMiniType>(request: ApiRequest<Schema>): Promise<z.infer<Schema>> {
  const correlationId = crypto.randomUUID();
  const response = await send(request, correlationId, TIMEOUT_MS);
  const parsed = request.schema.safeParse(await readJson(response, correlationId));
  if (!parsed.success) throw new ApiError({ kind: 'unexpected-response', correlationId });
  return parsed.data;
}

/** Pide un archivo a la API. Falla igual que `requestApi`. */
export async function requestFile(call: ApiCall): Promise<ApiFile> {
  const correlationId = crypto.randomUUID();
  const response = await send(call, correlationId, FILE_TIMEOUT_MS);
  const content = await untilConnectionFails(response.blob(), correlationId);
  const [, name] = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '') ?? [];
  // La API siempre dice el nombre. Sin él llegó otra cosa, como la página de un proxy, y no se guarda.
  if (name === undefined) throw new ApiError({ kind: 'unexpected-response', correlationId });
  return { name, content };
}

/** Devuelve la respuesta solo si es correcta. Su contenido puede no haber llegado todavía. */
async function send(call: ApiCall, correlationId: string, timeoutMs: number): Promise<Response> {
  const { method, path, body, signal } = call;
  const timeout = AbortSignal.timeout(timeoutMs);
  const arrival = fetch(`/api/v1${path}`, {
    method,
    headers: headersOf(call, correlationId),
    signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    ...(body && { body: JSON.stringify(body) }),
  });
  const response = await untilConnectionFails(arrival, correlationId);
  if (!response.ok) throw await toApiError(response, correlationId);
  return response;
}

function headersOf({ body, accessToken, idempotencyKey }: ApiCall, correlationId: string) {
  return {
    'x-correlation-id': correlationId,
    ...(body && { 'content-type': 'application/json' }),
    ...(accessToken !== undefined && { authorization: `Bearer ${accessToken}` }),
    ...(idempotencyKey !== undefined && { 'idempotency-key': idempotencyKey }),
  };
}

/** La conexión también puede cortarse a mitad de la respuesta. Eso no es lo mismo que una respuesta mal escrita. */
async function untilConnectionFails<Received>(arrival: Promise<Received>, correlationId: string): Promise<Received> {
  try {
    return await arrival;
  } catch (error) {
    throw new ApiError(toConnectionFailure(error, correlationId));
  }
}

function toConnectionFailure(error: unknown, correlationId: string): ApiFailure {
  const isTimeout = error instanceof DOMException && error.name === 'TimeoutError';
  return isTimeout ? { kind: 'timeout', correlationId } : { kind: 'no-connection' };
}

async function readJson(response: Response, correlationId: string): Promise<unknown> {
  const text = await untilConnectionFails(response.text(), correlationId);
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
