import type { FastifyInstance } from 'fastify';
import { Registry } from '@prometheus-io/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { healthRoutes } from '../http/health.routes.ts';
import { createHttpServer } from '../http/http-server.ts';
import { recordRequestDurations } from '../metrics/http-metrics.ts';

let server: FastifyInstance;
let registry: Registry;

beforeEach(async () => {
  server = await createHttpServer({ logger: new LogRecorder().logger, featureProblems: {} });
  registry = new Registry();
  recordRequestDurations(server, registry);
  await server.register(healthRoutes(() => Promise.resolve()));
  server.get('/things/:id', () => Promise.resolve({}));
});
afterEach(async () => {
  await server.close();
});

/** Las series que cuentan peticiones, con sus etiquetas. */
async function counted(): Promise<string[]> {
  const text = await registry.metrics();
  return text.split('\n').filter((line) => line.startsWith('http_request_duration_seconds_count'));
}

describe('the duration of requests', () => {
  it('is counted by route template, never by the address that was asked', async () => {
    await server.inject('/things/private-marker?search=private-marker');
    await server.inject('/things/another');

    expect(await counted()).toEqual([
      'http_request_duration_seconds_count{method="GET",route="/things/:id",status="200"} 2',
    ]);
  });

  it('puts every address without a route in the same series', async () => {
    await server.inject('/private-marker');
    await server.inject('/invented/again');

    expect(await counted()).toEqual([
      'http_request_duration_seconds_count{method="GET",route="unknown",status="404"} 2',
    ]);
  });

  it('leaves out the health checks', async () => {
    await server.inject('/health/live');
    await server.inject('/health/ready');

    expect(await counted()).toEqual([]);
  });

  it('can answer the targets of 0.2, 0.3, 1 and 5 seconds', async () => {
    await server.inject('/things/one');

    const text = await registry.metrics();

    for (const limit of ['0.2', '0.3', '1', '5']) expect(text).toContain(`_bucket{le="${limit}",`);
  });
});
