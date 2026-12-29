import { http, HttpResponse } from 'msw/http';
import { describe, expect, test, vi } from 'vitest';
import { api, marisol, problem, sessionOf } from '../../../tests/api.ts';
import { SessionStore } from '../store/session.store.ts';

const MARKER = 'taskflow.session';
const RENEWAL = '/api/v1/sessions/current/tokens';
const signedIn = { status: 'signed-in', user: marisol, accessToken: 'access-token' };

describe('FR-04 recovers the session when TaskFlow opens', () => {
  test('does not ask the API when nobody signed in on this browser', async () => {
    await expect(new SessionStore().current()).resolves.toEqual({ status: 'signed-out', reason: 'never-opened' });
  });

  test('asks once, however many need to know', async () => {
    localStorage.setItem(MARKER, marisol.id);
    const renew = vi.fn(() => HttpResponse.json(sessionOf(marisol)));
    api.use(http.post(RENEWAL, renew));
    const store = new SessionStore();

    const sessions = await Promise.all([store.current(), store.current()]);

    expect(sessions).toEqual([signedIn, signedIn]);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  test('only the API can end it', async () => {
    localStorage.setItem(MARKER, marisol.id);
    api.use(http.post(RENEWAL, () => problem(401, 'SESSION_ENDED')));

    const expired = { status: 'signed-out', reason: 'expired' };
    await expect(new SessionStore().current()).resolves.toEqual(expired);
    api.resetHandlers();
    // Ya se sabe que venció: otra pestaña lo dice también, sin preguntarle a la API.
    await expect(new SessionStore().current()).resolves.toEqual(expired);
  });
});

describe('FR-04 if the session could not be recovered', () => {
  test.each([
    [500, 'INTERNAL_ERROR'],
    [503, 'SERVICE_UNAVAILABLE'],
    [429, 'TOO_MANY_REQUESTS'],
  ])('a %i %s does not end it, and the next time tries again', async (status, code) => {
    localStorage.setItem(MARKER, marisol.id);
    api.use(
      http.post(RENEWAL, () => problem(status, code), { once: true }),
      http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))),
    );
    const store = new SessionStore();

    await expect(store.current()).rejects.toThrow(code);
    expect(localStorage.getItem(MARKER)).toBe(marisol.id);
    await expect(store.current()).resolves.toEqual(signedIn);
  });

  test('without connection it fails, and the next time tries again', async () => {
    localStorage.setItem(MARKER, marisol.id);
    api.use(
      http.post(RENEWAL, () => HttpResponse.error(), { once: true }),
      http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))),
    );
    const store = new SessionStore();

    await expect(store.current()).rejects.toThrow('no-connection');
    expect(localStorage.getItem(MARKER)).toBe(marisol.id);
    await expect(store.current()).resolves.toEqual(signedIn);
  });

  test('an empty token opens nothing', async () => {
    localStorage.setItem(MARKER, marisol.id);
    api.use(http.post(RENEWAL, () => HttpResponse.json({ ...sessionOf(marisol), accessToken: '' })));

    await expect(new SessionStore().current()).rejects.toThrow('unexpected-response');
  });
});

describe('FR-04 an answer that is late', () => {
  test('a late answer does not undo what happened meanwhile', async () => {
    localStorage.setItem(MARKER, 'someone-else');
    const store = new SessionStore();
    api.use(
      http.post(RENEWAL, () => {
        store.open(sessionOf(marisol));
        return problem(401, 'SESSION_ENDED');
      }),
    );

    await store.current();

    expect(localStorage.getItem(MARKER)).toBe(marisol.id);
    await expect(store.current()).resolves.toMatchObject(signedIn);
  });
});

describe('FR-04 the tabs agree', () => {
  function followedStore() {
    const store = new SessionStore();
    const listener = vi.fn();
    store.subscribe(listener);
    return { store, listener, stop: store.followOtherTabs() };
  }

  test('closing the session in another tab closes it here', async () => {
    const { store, listener, stop } = followedStore();
    store.open(sessionOf(marisol));
    localStorage.removeItem(MARKER);
    window.dispatchEvent(new StorageEvent('storage', { key: MARKER }));
    stop();

    await expect(store.current()).resolves.toEqual({ status: 'signed-out', reason: 'closed' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  test('clearing the data of the site closes it too', async () => {
    const { store, stop } = followedStore();
    store.open(sessionOf(marisol));
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    stop();

    await expect(store.current()).resolves.toEqual({ status: 'signed-out', reason: 'closed' });
  });

  test('ignores what other things are stored, and stops listening', () => {
    const { listener, stop } = followedStore();

    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    stop();
    window.dispatchEvent(new StorageEvent('storage', { key: MARKER }));

    expect(listener).not.toHaveBeenCalled();
  });
});
