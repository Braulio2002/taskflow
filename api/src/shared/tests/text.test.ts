import { describe, expect, it } from 'vitest';
import { normalizeText } from '../domain/text.ts';

const COMBINING_ACCENT = '\u0301';
const MARK_BELOW = '\u0316';

describe('normalizeText', () => {
  it('joins up to 30 marks to their letter, the most that a real text has', () => {
    const typed = `a${COMBINING_ACCENT.repeat(15)}${MARK_BELOW.repeat(15)}`;
    expect(normalizeText(typed)).toBe(typed.normalize('NFC'));
  });

  it('leaves alone a letter with more marks than that, because sorting thousands would block the server', () => {
    const typed = `a${COMBINING_ACCENT.repeat(16_000)}${MARK_BELOW.repeat(16_000)}`;
    expect(normalizeText(typed)).toBe(typed);
  });
});
