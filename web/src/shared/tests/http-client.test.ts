import { http, HttpResponse } from 'msw/http';
import { describe, expect, test, vi } from 'vitest';
import * as z from 'zod/mini';
import { api, correlationId, holdAnswer, problem } from '../../tests/api.ts';
import { ApiError } from '../services/api-error.ts';
import { requestApi, requestFile } from '../services/http-client.ts';

const schema = z.object({ greeting: z.string() });
const greet = () => requestApi({ method: 'GET', path: '/greeting', schema });

async function failureOf(request: Promise<object>) {
  const error: unknown = await request.catch((reason: unknown) => reason);
  if (!(error instanceof ApiError)) throw new Error('It should fail with an ApiError', { cause: error });
  return error;
}

test('sends the data as JSON, with an id to follow the request', async () => {
  let received: Request | undefined;
  api.use(
    http.post('/api/v1/greeting', ({ request }) => {
      received = request.clone();
      return HttpResponse.json({ greeting: 'Hola', extra: true }, { status: 201 });
    }),
  );

  const answer = await requestApi({ method: 'POST', path: '/greeting', body: { name: 'Ana' }, schema });

  expect(answer).toEqual({ greeting: 'Hola' });
  expect(await received?.json()).toEqual({ name: 'Ana' });
  expect(received?.headers.get('content-type')).toBe('application/json');
  expect(received?.headers.get('x-correlation-id')).toMatch(/^[0-9a-f-]{36}$/);
});

test('a private request carries who asks, and a repeated one the key of the first', async () => {
  let received: Request | undefined;
  api.use(
    http.put('/api/v1/greeting', ({ request }) => {
      received = request;
      return HttpResponse.json({ greeting: 'Hola' });
    }),
  );

  await requestApi({ method: 'PUT', path: '/greeting', schema, accessToken: 'access-token', idempotencyKey: 'key-1' });

  expect(received?.headers.get('authorization')).toBe('Bearer access-token');
  expect(received?.headers.get('idempotency-key')).toBe('key-1');
});

test('a public request does not carry them', async () => {
  let received: Request | undefined;
  api.use(
    http.get('/api/v1/greeting', ({ request }) => {
      received = request;
      return HttpResponse.json({ greeting: 'Hola' });
    }),
  );

  await greet();

  expect(received?.headers.has('authorization')).toBe(false);
  expect(received?.headers.has('idempotency-key')).toBe(false);
});

test('an answer that is no longer needed can be abandoned', async () => {
  const { untilReleased, release } = holdAnswer();
  const abandonment = new AbortController();
  api.use(
    http.get('/api/v1/greeting', async () => {
      abandonment.abort();
      await untilReleased;
      return HttpResponse.json({ greeting: 'Hola' });
    }),
  );

  const request = requestApi({ method: 'GET', path: '/greeting', schema, signal: abandonment.signal });

  await expect(request).rejects.toThrow('no-connection');
  release();
});

test('accepts an answer without content', async () => {
  api.use(http.delete('/api/v1/greeting', () => new HttpResponse(null, { status: 204 })));

  await expect(requestApi({ method: 'DELETE', path: '/greeting', schema: z.undefined() })).resolves.toBeUndefined();
});

describe('a failure says what happened', () => {
  test('the API rejects the request', async () => {
    const errors = [{ field: 'name', code: 'NAME_REQUIRED' }];
    api.use(http.get('/api/v1/greeting', () => problem(422, 'VALIDATION_FAILED', { errors, retryAfter: 7 })));

    const error = await failureOf(greet());

    expect(error.failure).toEqual({
      kind: 'problem',
      status: 422,
      code: 'VALIDATION_FAILED',
      correlationId,
      fields: errors,
      retryAfterSeconds: 7,
    });
    expect(error.is('VALIDATION_FAILED')).toBe(true);
    expect(error.isTemporary).toBe(false);
  });

  // El cuerpo de infrastructure/aws/waf.tf: el cortafuegos contesta sin llegar a la API y no puede copiar el código.
  test('a firewall in the middle rejects too many requests, without an id', async () => {
    const body = {
      type: 'urn:taskflow:problem:too-many-requests',
      title: 'Too many requests in a short time',
      status: 429,
      code: 'TOO_MANY_REQUESTS',
    };
    let sentId: string | null = null;
    api.use(
      http.get('/api/v1/greeting', ({ request }) => {
        sentId = request.headers.get('x-correlation-id');
        return HttpResponse.json(body, { status: 429, headers: { 'retry-after': '60' } });
      }),
    );

    const error = await failureOf(greet());

    expect(error.is('TOO_MANY_REQUESTS')).toBe(true);
    expect(error.retryAfterSeconds).toBe(60);
    expect(error.failure).toHaveProperty('correlationId', sentId);
  });
});

describe('an answer that cannot be read says what happened', () => {
  test('something in the middle answers with a page', async () => {
    api.use(http.get('/api/v1/greeting', () => HttpResponse.html('<h1>Bad gateway</h1>', { status: 502 })));

    const error = await failureOf(greet());

    expect(error.failure).toMatchObject({ kind: 'problem', status: 502, code: 'UNKNOWN', fields: [] });
    expect(error.isTemporary).toBe(true);
  });

  test('the answer does not have the agreed shape', async () => {
    api.use(http.get('/api/v1/greeting', () => HttpResponse.json({ greeting: 5 })));

    const error = await failureOf(greet());

    expect(error.failure.kind).toBe('unexpected-response');
    expect(error.isTemporary).toBe(false);
  });
});

describe('a failure of the connection says what happened', () => {
  test('there is no connection', async () => {
    api.use(http.get('/api/v1/greeting', () => HttpResponse.error()));

    const error = await failureOf(greet());

    expect(error.failure).toEqual({ kind: 'no-connection' });
    expect(error.isTemporary).toBe(true);
  });

  test.each([
    ['the connection is cut', new TypeError('network error'), 'no-connection'],
    ['the time runs out', new DOMException('Too long', 'TimeoutError'), 'timeout'],
  ])('%s in the middle of the answer', async (_case, reason, kind) => {
    api.use(http.get('/api/v1/greeting', () => HttpResponse.json({ greeting: 'Hola' })));
    vi.spyOn(Response.prototype, 'text').mockRejectedValueOnce(reason);

    const error = await failureOf(greet());

    expect(error.failure.kind).toBe(kind);
    expect(error.isTemporary).toBe(true);
  });

  test('the API takes too long', async () => {
    api.use(http.get('/api/v1/greeting', () => HttpResponse.json({ greeting: 'Hola' })));
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort(new DOMException('Too long', 'TimeoutError')));

    const error = await failureOf(greet());

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(error.failure.kind).toBe('timeout');
    expect(error.isTemporary).toBe(true);
    expect(error.fields).toEqual([]);
    expect(error.retryAfterSeconds).toBe(0);
  });
});

describe('FR-17 a file', () => {
  const download = () => requestFile({ method: 'GET', path: '/greeting/file', accessToken: 'access-token' });
  const answerWith = (headers: Record<string, string>) => {
    api.use(http.get('/api/v1/greeting/file', () => new HttpResponse('Año;Ñandú', { headers })));
  };

  test('arrives as it was sent, with the name that the API gave it', async () => {
    answerWith({
      'content-disposition': 'attachment; filename="saludo.csv"',
      'content-type': 'text/csv; charset=utf-8',
    });

    const { name, content } = await download();

    expect(name).toBe('saludo.csv');
    expect(content.type).toBe('text/csv;charset=utf-8');
    await expect(content.text()).resolves.toBe('Año;Ñandú');
  });

  test('without a name is something else, like the page of a proxy, and it is not given', async () => {
    answerWith({ 'content-type': 'text/html' });

    const error = await failureOf(download());

    expect(error.failure.kind).toBe('unexpected-response');
  });

  test('that the API rejects says why', async () => {
    api.use(http.get('/api/v1/greeting/file', () => problem(410, 'REPORT_FILE_GONE')));

    const error = await failureOf(download());

    expect(error.is('REPORT_FILE_GONE')).toBe(true);
  });

  test('whose connection is cut halfway is not given', async () => {
    answerWith({});
    vi.spyOn(Response.prototype, 'blob').mockRejectedValueOnce(new TypeError('network error'));

    const error = await failureOf(download());

    expect(error.failure).toEqual({ kind: 'no-connection' });
  });
});
