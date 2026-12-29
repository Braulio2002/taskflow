import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { createHttpServer } from '../http/http-server.ts';

it('a request in progress gets its answer, and its connection does not hold back the shutdown', async () => {
  const server = await createHttpServer({ logger: new LogRecorder().logger, featureProblems: {} });
  const arrived = vi.fn();
  let release = (): void => undefined;
  server.get('/slow', async () => {
    arrived();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { status: 'ok' };
  });
  await server.listen({ host: '127.0.0.1', port: 0 });
  const { port } = server.server.address() as AddressInfo;

  const answer = fetch(`http://127.0.0.1:${String(port)}/slow`);
  await vi.waitFor(() => {
    expect(arrived).toHaveBeenCalled();
  });
  const closed = server.close();
  await vi.waitFor(() => {
    expect(server.server.listening).toBe(false);
  });
  release();

  const response = await answer;
  expect(await response.json()).toEqual({ status: 'ok' });
  // Sin esto el servidor esperaría a que Nginx suelte la conexión, y Docker lo mataría antes.
  expect(response.headers.get('connection')).toBe('close');
  await closed;
});
