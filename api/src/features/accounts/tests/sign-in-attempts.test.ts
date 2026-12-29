import { describe, expect, it } from 'vitest';
import { areAttemptsExhausted, secondsUntilNextAttempt } from '../domain/sign-in-attempts.ts';

const windowStartedAt = new Date('2026-12-28T14:00:00.000Z');

describe('sign-in attempts', () => {
  it('FR-03 checks the fifth attempt and blocks the sixth', () => {
    expect(areAttemptsExhausted({ count: 5, windowStartedAt })).toBe(false);
    expect(areAttemptsExhausted({ count: 6, windowStartedAt })).toBe(true);
  });

  it.each([
    ['at the start', '14:00:00.000', 300],
    ['halfway, rounding up', '14:02:30.400', 150],
    ['at the very end, never zero', '14:05:00.000', 1],
  ])('FR-03 says how long to wait %s', (_case, time, seconds) => {
    const attempts = { count: 6, windowStartedAt };
    expect(secondsUntilNextAttempt(attempts, new Date(`2026-12-28T${time}Z`))).toBe(seconds);
  });
});
