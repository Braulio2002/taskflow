import { describe, expect, it } from 'vitest';
import { NAME_MAX_LENGTH, parsePersonName } from '../domain/person-name.ts';

describe('parsePersonName', () => {
  it('FR-01 removes the spaces around the name', () => {
    expect(parsePersonName('  Marisol Quispe ')).toEqual({ ok: true, value: 'Marisol Quispe' });
  });

  it('FR-01 stores an accent the same way no matter how it was typed', () => {
    expect(parsePersonName('Jose\u0301')).toEqual({ ok: true, value: 'Jos\u00e9' });
  });

  it.each([
    ['empty', ''],
    ['only spaces', ' \t \n '],
  ])('FR-01 rejects a name that is %s', (_case, text) => {
    expect(parsePersonName(text)).toEqual({ ok: false, code: 'NAME_REQUIRED' });
  });

  it('BR-04 counts code points: 80 emojis fit and 81 do not', () => {
    expect(parsePersonName('😀'.repeat(NAME_MAX_LENGTH)).ok).toBe(true);
    expect(parsePersonName('😀'.repeat(NAME_MAX_LENGTH + 1))).toEqual({ ok: false, code: 'NAME_TOO_LONG' });
  });

  it.each([
    ['a null byte, which PostgreSQL cannot store', 'Ana\u0000Paz'],
    ['a line break', 'Ana\nPaz'],
    ['half of an emoji', 'Ana \ud83d Paz'],
  ])('FR-01 rejects a name with %s', (_case, text) => {
    expect(parsePersonName(text)).toEqual({ ok: false, code: 'NAME_HAS_INVALID_CHARACTERS' });
  });
});
