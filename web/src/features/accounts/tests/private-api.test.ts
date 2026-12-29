import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import * as z from 'zod/mini';
import { api, holdAnswer, marisol, problem, sessionOf } from '../../../tests/api.ts';
import { requestPrivateApi, requestPrivateFile } from '../services/private-api.ts';
import { sessionStore } from '../store/session.store.ts';

const RENEWAL = '/api/v1/sessions/current/tokens';
const NOTES = '/api/v1/notes';
const joaquin = { ...marisol, id: '019a5b1e-0000-7e8f-9a0b-1c2d3e4f5a6b', name: 'Joaquín Ríos' };

const renewal = vi.fn(() => HttpResponse.json({ ...sessionOf(marisol), accessToken: 'renewed-token' }));
const askForNotes = () => requestPrivateApi({ method: 'GET', path: '/notes', schema: z.object({ count: z.number() }) });

/** Sirve de respuesta y de archivo, con el nombre que la API siempre les pone. */
const notes = () =>
  HttpResponse.json({ count: 3 }, { headers: { 'content-disposition': 'attachment; filename="notas.json"' } });

/** Una API que solo acepta este permiso, y anota los que recibe. */
function acceptOnly(accessToken: string): (string | null)[] {
  const received: (string | null)[] = [];
  api.use(
    http.get(NOTES, ({ request }) => {
      const authorization = request.headers.get('authorization');
      received.push(authorization);
      return authorization === `Bearer ${accessToken}` ? notes() : problem(401, 'UNAUTHENTICATED');
    }),
  );
  return received;
}

beforeEach(() => {
  renewal.mockClear();
  sessionStore.open(sessionOf(marisol));
  api.use(http.post(RENEWAL, renewal));
});

test('FR-04 asks in the name of who signed in', async () => {
  const received = acceptOnly('access-token');

  await expect(askForNotes()).resolves.toEqual({ count: 3 });

  expect(received).toEqual(['Bearer access-token']);
  expect(renewal).not.toHaveBeenCalled();
});

test('FR-04 a permission that expired is renewed, and nobody notices', async () => {
  const received = acceptOnly('renewed-token');
  const onChange = vi.fn();
  const unsubscribe = sessionStore.subscribe(onChange);

  await expect(askForNotes()).resolves.toEqual({ count: 3 });
  unsubscribe();

  expect(received).toEqual(['Bearer access-token', 'Bearer renewed-token']);
  expect(onChange).not.toHaveBeenCalled();
});

test('FR-04 several requests rejected at once renew it only once', async () => {
  acceptOnly('renewed-token');

  const answers = await Promise.all([askForNotes(), askForNotes(), askForNotes()]);

  expect(answers).toEqual([{ count: 3 }, { count: 3 }, { count: 3 }]);
  expect(renewal).toHaveBeenCalledTimes(1);
});

test('FR-04 a rejection that arrives late uses the permission that is already new', async () => {
  const { untilReleased, release } = holdAnswer();
  api.use(
    http.get(NOTES, async ({ request }) => {
      if (request.headers.get('authorization') === 'Bearer renewed-token') return HttpResponse.json({ count: 3 });
      await untilReleased;
      return problem(401, 'UNAUTHENTICATED');
    }),
  );
  const late = askForNotes();
  await sessionStore.renew('access-token');
  release();

  await expect(late).resolves.toEqual({ count: 3 });

  expect(renewal).toHaveBeenCalledTimes(1);
});

test('a request that failed for another reason does not renew anything', async () => {
  api.use(http.get(NOTES, () => problem(404, 'TASK_NOT_FOUND')));

  await expect(askForNotes()).rejects.toThrow('TASK_NOT_FOUND');

  expect(renewal).not.toHaveBeenCalled();
});

test('FR-04 it is repeated once: if the new permission does not work either, it fails', async () => {
  const received = acceptOnly('another-token');

  await expect(askForNotes()).rejects.toThrow('UNAUTHENTICATED');

  expect(received).toHaveLength(2);
});

describe('FR-04 when the session is no longer the same', () => {
  test('if it ended, the screen is told and the request is not repeated', async () => {
    api.use(http.post(RENEWAL, () => problem(401, 'SESSION_ENDED')));
    const received = acceptOnly('renewed-token');
    const onChange = vi.fn();
    const unsubscribe = sessionStore.subscribe(onChange);

    await expect(askForNotes()).rejects.toThrow('UNAUTHENTICATED');
    unsubscribe();

    expect(received).toHaveLength(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    await expect(sessionStore.current()).resolves.toEqual({ status: 'signed-out', reason: 'expired' });
  });

  test('if now it belongs to another person, nothing is asked in their name', async () => {
    api.use(http.post(RENEWAL, () => HttpResponse.json({ ...sessionOf(joaquin), accessToken: 'renewed-token' })));
    const received = acceptOnly('renewed-token');
    const onChange = vi.fn();
    const unsubscribe = sessionStore.subscribe(onChange);

    await expect(askForNotes()).rejects.toThrow('UNAUTHENTICATED');
    unsubscribe();

    expect(received).toEqual(['Bearer access-token']);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('if it was closed, it is asked without a permission and the API rejects it', async () => {
    sessionStore.close();
    const received = acceptOnly('access-token');

    await expect(askForNotes()).rejects.toThrow('UNAUTHENTICATED');

    expect(received).toEqual([null]);
    expect(renewal).not.toHaveBeenCalled();
  });
});

describe('FR-17 a private file', () => {
  const askForFile = () => requestPrivateFile({ method: 'GET', path: '/notes' });

  test('is renewed like any other request', async () => {
    const received = acceptOnly('renewed-token');

    await expect(askForFile()).resolves.toMatchObject({ content: expect.any(Blob) as Blob });

    expect(received).toEqual(['Bearer access-token', 'Bearer renewed-token']);
  });

  test.each([
    [
      'the session was closed',
      () => {
        sessionStore.close();
      },
    ],
    [
      'another person signed in',
      () => {
        sessionStore.open(sessionOf(joaquin));
      },
    ],
  ])('FR-04 is not given if while it arrived %s', async (_case, change) => {
    const { untilReleased, release } = holdAnswer();
    const asked = vi.fn();
    api.use(
      http.get(NOTES, async () => {
        asked();
        await untilReleased;
        return notes();
      }),
    );
    const file = askForFile();
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });
    change();
    release();

    await expect(file).resolves.toBeUndefined();
  });
});
