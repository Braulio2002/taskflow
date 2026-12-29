import { expect, test, vi } from 'vitest';
import { correlationId } from '../../tests/api.ts';
import { ApiError, type ApiFailure } from '../services/api-error.ts';
import { describeFailure } from '../services/describe-failure.ts';

const rejected = (status: number, code: string): ApiFailure => ({
  kind: 'problem',
  status,
  code,
  correlationId,
  fields: [],
  retryAfterSeconds: 0,
});

test.each<[string, ApiFailure, { text: string; errorCode?: string }]>([
  [
    'no connection, without a code because nothing arrived',
    { kind: 'no-connection' },
    { text: 'No hay conexión con TaskFlow. Revisa tu internet y vuelve a intentarlo.' },
  ],
  [
    'a slow server',
    { kind: 'timeout', correlationId },
    { text: 'TaskFlow tardó demasiado en responder. Vuelve a intentarlo.', errorCode: '7F3A-91C2' },
  ],
  [
    'too many requests',
    rejected(429, 'TOO_MANY_REQUESTS'),
    { text: 'Hiciste muchas solicitudes seguidas. Espera un momento y vuelve a intentarlo.' },
  ],
  [
    'an error of the server',
    rejected(500, 'INTERNAL_ERROR'),
    { text: 'Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos.', errorCode: '7F3A-91C2' },
  ],
])('FR-18 describes %s', (_case, failure, description) => {
  expect(describeFailure(new ApiError(failure))).toEqual(description);
});

test('FR-18 an error of the page itself has no code to look for', () => {
  expect(describeFailure(new TypeError('x is undefined'))).toEqual({
    text: 'Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos.',
  });
});

test('a file of the web that did not arrive is not our fault without connection', () => {
  const missing = new TypeError('Failed to fetch dynamically imported module');
  expect(describeFailure(missing).text).toBe('Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos.');

  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

  expect(describeFailure(missing).text).toBe('No hay conexión con TaskFlow. Revisa tu internet y vuelve a intentarlo.');
});
