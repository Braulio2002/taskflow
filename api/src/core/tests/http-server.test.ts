import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { DomainError } from '../../shared/domain/domain-error.ts';
import { ErrorTranslator } from '../http/error-translator.ts';
import { createHttpServer } from '../http/http-server.ts';

const CORRELATION_ID = '3f0c2f43-9d0c-4b5e-8a4e-6f0e5f7a91c2';

class TeapotError extends DomainError {
  readonly code = 'TEAPOT';
  override readonly retryAfterSeconds = 9;
}
class ForgottenError extends DomainError {
  readonly code = 'NOBODY_GAVE_ME_A_STATUS';
}

const failures = {
  teapot: () => new TeapotError('teapot'),
  forgotten: () => new ForgottenError('forgotten'),
  bug: () => new TypeError('secret detail of the code'),
  outage: () => Object.assign(new Error('connect ECONNREFUSED 10.0.0.5'), { code: 'ECONNREFUSED' }),
};

let logs: LogRecorder;
let server: FastifyInstance;

beforeEach(async () => {
  logs = new LogRecorder();
  server = await createHttpServer({
    logger: logs.logger,
    featureProblems: { TEAPOT: { status: 418, title: 'Teapot' } },
  });
  const typed = server.withTypeProvider<ZodTypeProvider>();
  const body = z.strictObject({ title: z.string().min(1, 'TITLE_REQUIRED'), when: z.iso.date().optional() });
  typed.post('/echo', { schema: { body } }, async (request) => {
    logs.logger.info('inside the route');
    return request.body;
  });
  const params = z.object({ name: z.enum(['teapot', 'forgotten', 'bug', 'outage']) });
  typed.get('/fail/:name', { schema: { params } }, async (request) => {
    throw failures[request.params.name]();
  });
  typed.get('/health/live', async () => ({ status: 'ok' }));
});
afterEach(async () => {
  await server.close();
});

const post = async (payload: string | object, headers: Record<string, string> = {}) =>
  server.inject({ method: 'POST', url: '/echo', payload, headers });

describe('HTTP server correlation id', () => {
  it('keeps the one the web sent, in the header and in every log line of the request', async () => {
    const response = await post({ title: 'x' }, { 'x-correlation-id': CORRELATION_ID });
    expect(response.headers['x-correlation-id']).toBe(CORRELATION_ID);
    expect(logs.lines.map((line) => [line.message, line.correlationId])).toEqual([
      ['inside the route', CORRELATION_ID],
      ['request completed', CORRELATION_ID],
    ]);
  });

  it.each(['not-a-uuid', '', `${CORRELATION_ID}\u00e1`, '00000000-0000-0000-0000-000000000000'])(
    'replaces %j with a new one',
    async (received) => {
      const response = await post({ title: 'x' }, { 'x-correlation-id': received });
      expect(response.headers['x-correlation-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
    },
  );
});

describe('HTTP server errors', () => {
  it('answers even when a library throws something that is not an error', () => {
    const translated = new ErrorTranslator({}).translate('just a text', CORRELATION_ID);
    expect(translated).toMatchObject({ isUnexpected: true, problem: { status: 500, code: 'INTERNAL_ERROR' } });
  });

  it('answers a domain error with the status of its feature and how long to wait', async () => {
    const response = await server.inject({ url: '/fail/teapot', headers: { 'x-correlation-id': CORRELATION_ID } });
    expect(response.statusCode).toBe(418);
    expect(response.headers).toMatchObject({ 'content-type': 'application/problem+json', 'retry-after': '9' });
    expect(response.json()).toEqual({
      type: 'urn:taskflow:problem:teapot',
      title: 'Teapot',
      status: 418,
      code: 'TEAPOT',
      correlationId: CORRELATION_ID,
    });
  });

  it.each([
    { name: 'bug', status: 500, code: 'INTERNAL_ERROR', detail: 'secret detail' },
    { name: 'forgotten', status: 500, code: 'INTERNAL_ERROR', detail: 'forgotten' },
    { name: 'outage', status: 503, code: 'SERVICE_UNAVAILABLE', detail: '10.0.0.5' },
  ])('hides the detail of the failure «$name» and writes it in the log', async ({ name, status, code, detail }) => {
    const response = await server.inject({ url: `/fail/${name}` });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ code });
    expect(response.body).not.toContain(detail);
    const failure = logs.lines.find((line) => line.message === 'request failed');
    expect(failure).toMatchObject({ level: 'error', code, correlationId: response.headers['x-correlation-id'] });
    expect(JSON.stringify(failure)).toContain(detail);
  });
});

describe('HTTP server with a request it cannot accept', () => {
  it('says which fields are wrong, each one with its code', async () => {
    const response = await post({ title: '', when: 'yesterday', color: 'red', size: 3 });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [
        { field: 'title', code: 'TITLE_REQUIRED' },
        { field: 'when', code: 'INVALID' },
        { field: 'color', code: 'UNKNOWN_FIELD' },
        { field: 'size', code: 'UNKNOWN_FIELD' },
      ],
    });
  });

  it.each([
    ['a missing field', {}, 'title'],
    ['a field of another type', { title: 5 }, 'title'],
    ['a body that is not an object', '[]', 'body'],
  ])('names the problem of %s', async (_case, payload, field) => {
    const response = await post(payload, { 'content-type': 'application/json' });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ errors: [{ field, code: 'INVALID_TYPE' }] });
  });

  it.each([
    { problem: 'broken JSON', payload: '{"title":', status: 400, code: 'MALFORMED_REQUEST' },
    { problem: 'an empty body', payload: '', status: 400, code: 'MALFORMED_REQUEST' },
    {
      problem: 'too much data',
      payload: `{"title":"${'x'.repeat(70_000)}"}`,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    },
    { problem: 'another format', payload: '<a/>', type: 'text/xml', status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' },
  ])('answers $problem in the same format', async ({ payload, type = 'application/json', status, code }) => {
    const response = await post(payload, { 'content-type': type });
    expect(response.statusCode).toBe(status);
    expect(response.headers['content-type']).toBe('application/problem+json');
    expect(response.json()).toMatchObject({ status, code });
  });
});

describe('HTTP server with an address or a key it does not know', () => {
  it('answers an unknown address in the same format', async () => {
    const response = await server.inject({ url: '/nothing-here' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'ROUTE_NOT_FOUND' });
  });

  it('ignores a prototype key in the body instead of applying it', async () => {
    const response = await post('{"title":"x","__proto__":{"admin":true}}', { 'content-type': 'application/json' });
    expect(response.statusCode).toBe(400);
  });
});

describe('HTTP server', () => {
  it('writes the route in the log, never the address with what the person searched', async () => {
    await server.inject({ url: '/fail/teapot?q=despido+de+Ana' });
    await server.inject({ url: '/nothing/Ana' });
    expect(logs.text).not.toContain('Ana');
    const completed = logs.lines.filter((line) => line.message === 'request completed');
    expect(completed).toMatchObject([
      { method: 'GET', route: '/fail/:name', status: 418 },
      { method: 'GET', route: 'unknown', status: 404 },
    ]);
  });

  it('does not fill the log with health probes', async () => {
    await server.inject({ url: '/health/live' });
    expect(logs.lines).toEqual([]);
  });

  it('asks the browser not to store any answer', async () => {
    const response = await post({ title: 'x' });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
