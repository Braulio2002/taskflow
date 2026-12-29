import { describe, expect, it } from 'vitest';
import { toSafeInteger } from '../database/safe-integer.ts';

describe('toSafeInteger', () => {
  it('reads the numbers that PostgreSQL sends as text', () => {
    expect(toSafeInteger('9007199254740991')).toBe(9_007_199_254_740_991);
  });

  it.each(['9007199254740992', '1.5', 'x'])('fails with %s instead of giving a wrong number', (text) => {
    expect(() => toSafeInteger(text)).toThrow(RangeError);
  });
});
