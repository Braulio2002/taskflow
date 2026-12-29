import { afterEach, describe, expect, it, vi } from 'vitest';
import { toSafeInteger } from '../database/safe-integer.ts';
import { failureReason } from '../logging/failure-reason.ts';
import { Backoff, pause } from '../time/backoff.ts';

describe('toSafeInteger', () => {
  it('reads the numbers that PostgreSQL sends as text', () => {
    expect(toSafeInteger('9007199254740991')).toBe(9_007_199_254_740_991);
  });

  it.each(['9007199254740992', '1.5', 'x'])('fails with %s instead of giving a wrong number', (text) => {
    expect(() => toSafeInteger(text)).toThrow(RangeError);
  });
});

describe('failureReason', () => {
  it.each([
    ['its message', new Error('broken'), 'broken'],
    ['its code too', Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }), 'ECONNREFUSED: connect'],
    ['only the code, if there is no message', Object.assign(new AggregateError([]), { code: 'X' }), 'X'],
    ['its name, if there is nothing else', new TypeError(''), 'TypeError'],
    ['the value, if it is not an error', 'broken', 'broken'],
  ])('tells %s', (_case, error, reason) => {
    expect(failureReason(error)).toBe(reason);
  });
});

describe('Backoff', () => {
  it('waits longer each time, up to five seconds', () => {
    const backoff = new Backoff();
    for (const limit of [200, 400, 800, 1600, 3200, 5000, 5000]) {
      const delay = backoff.next();
      expect(delay).toBeGreaterThanOrEqual(limit / 2);
      expect(delay).toBeLessThanOrEqual(limit);
    }
  });

  it('starts again after a recovery', () => {
    const backoff = new Backoff();
    for (let failure = 0; failure < 5; failure += 1) backoff.next();
    backoff.reset();
    expect(backoff.next()).toBeLessThanOrEqual(200);
  });
});

describe('pause', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends on time', async () => {
    vi.useFakeTimers();
    const waiting = pause(1000, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(waiting).resolves.toBeUndefined();
  });

  it('ends as soon as it is asked to stop, and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const stopping = new AbortController();
    const waiting = pause(1000, stopping.signal);
    stopping.abort();
    await waiting;
    await pause(1000, stopping.signal);
    expect(vi.getTimerCount()).toBe(0);
  });
});
