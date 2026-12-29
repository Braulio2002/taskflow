import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EMAIL_MAX_LENGTH, parseEmail } from '../domain/email.ts';

const atLength = (length: number): string => `${'a'.repeat(length - '@example.com'.length)}@example.com`;

describe('parseEmail', () => {
  it('FR-01 accepts an address and stores it in lowercase without spaces around it', () => {
    expect(parseEmail('  Marisol.Quispe+Tareas@Example.com ')).toEqual({
      ok: true,
      value: 'marisol.quispe+tareas@example.com',
    });
  });

  it.each([
    ['empty', ''],
    ['without at sign', 'marisol.example.com'],
    ['without a domain ending', 'marisol@example'],
    ['with an empty label', 'marisol@example..com'],
    ['with a space inside', 'mari sol@example.com'],
    ['with two at signs', 'marisol@quispe@example.com'],
    ['with a line break inside', 'marisol@example.com\nbcc:x@example.com'],
    ['with a Cyrillic letter that looks Latin', 'mаrisol@example.com'],
  ])('FR-01 rejects an address %s', (_case, text) => {
    expect(parseEmail(text)).toEqual({ ok: false, code: 'EMAIL_INVALID' });
  });

  it('FR-01 accepts the longest address and rejects one more character', () => {
    expect(parseEmail(atLength(EMAIL_MAX_LENGTH)).ok).toBe(true);
    expect(parseEmail(atLength(EMAIL_MAX_LENGTH + 1)).ok).toBe(false);
  });

  it('FR-01 answers for any text, and parsing twice changes nothing', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary' }), fc.emailAddress()), (text) => {
        const parsed = parseEmail(text);
        expect(parsed.ok ? parseEmail(parsed.value) : parsed).toEqual(parsed);
      }),
    );
  });
});
