import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError } from '../../shared/services/api-error.ts';
import { correlationId } from '../../tests/api.ts';
import { createQueryClient, shouldRetry } from '../query-client.ts';
import { reloadOnMissingChunk } from '../reload-on-missing-chunk.ts';

const answered = (status: number) =>
  new ApiError({ kind: 'problem', status, code: 'ANY', correlationId, fields: [], retryAfterSeconds: 0 });

test('a request is repeated once, and only when that can change the answer', () => {
  expect(shouldRetry(0, new ApiError({ kind: 'no-connection' }))).toBe(true);
  expect(shouldRetry(0, answered(503))).toBe(true);
  expect(shouldRetry(1, answered(503))).toBe(false);
  expect(shouldRetry(0, answered(404))).toBe(false);
  expect(shouldRetry(0, new TypeError('x is undefined'))).toBe(false);
});

test('without connection a request fails instead of waiting forever', () => {
  const { queries, mutations } = createQueryClient().getDefaultOptions();

  expect([queries?.networkMode, mutations?.networkMode]).toEqual(['always', 'always']);
});

let stop: () => void;
let router: ReturnType<typeof createMemoryRouter>;
const reload = vi.fn<(address: string) => void>();
/** Lo que hace la página cada vez que se carga: también después de recargarse. */
const openTab = () => {
  stop = reloadOnMissingChunk(router, () => {
    reload(router.state.location.pathname);
  });
};
const missChunk = () => {
  const event = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  vi.useFakeTimers();
  reload.mockClear();
  router = createMemoryRouter([
    { path: '/' },
    {
      path: '/register',
      lazy: async () => {
        await Promise.resolve();
        missChunk();
        throw new TypeError('Failed to fetch dynamically imported module');
      },
    },
  ]);
  openTab();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

test('after a new version the page reloads by itself, and only once', () => {
  // El error sigue su camino: detenerlo dejaría a la página sin componente, y fallaría por otra cosa.
  expect(missChunk().defaultPrevented).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);

  // La página recargada pide el mismo archivo y sigue sin estar: si lo olvidara, se recargaría sin fin.
  stop();
  openTab();
  vi.advanceTimersByTime(9_999);
  missChunk();
  expect(reload).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(1);
  missChunk();
  expect(reload).toHaveBeenCalledTimes(2);
});

test('if it was missing on the way to another page, that is the page that opens', async () => {
  await router.navigate('/register');

  expect(reload.mock.calls).toEqual([['/register']]);
});

test('without connection the page does not reload, because it would be lost', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

  missChunk();
  expect(reload).not.toHaveBeenCalled();
});
