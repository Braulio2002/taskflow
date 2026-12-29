import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { UuidV7Generator } from '../ids/uuid-v7-generator.ts';

describe('UuidV7Generator', () => {
  const at = (milliseconds: number): string => new UuidV7Generator({ now: () => new Date(milliseconds) }).next();
  const anyTime = fc.integer({ min: 0, max: 2 ** 48 - 1 });

  it('writes a valid version 7 identifier that starts with the time', () => {
    fc.assert(
      fc.property(anyTime, (milliseconds) => {
        const id = at(milliseconds);
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(milliseconds);
      }),
    );
  });

  it('sorts by the moment it was created', () => {
    fc.assert(
      fc.property(anyTime, anyTime, (one, other) => {
        fc.pre(one !== other);
        expect(at(one) < at(other)).toBe(one < other);
      }),
    );
  });

  it('never repeats, even in the same millisecond', () => {
    const ids = Array.from({ length: 1000 }, () => at(1_767_000_000_000));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
