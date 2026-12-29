import { describe, expect, it } from 'vitest';
import { parseSearch, toSearchText } from '../domain/search-text.ts';
import { parseTaskDescription, parseTaskTitle } from '../domain/task-text.ts';

const ASTRONAUT = '👩‍🚀';
const COMBINING_ACCENT = '\u0301';
const ZERO_WIDTH_SPACE = '\u200b';
const HALF_AN_EMOJI = '\ud83d';

describe('parseTaskTitle', () => {
  it('BR-04 removes the spaces around and joins each letter with its accent', () => {
    expect(parseTaskTitle(`  Revisio${COMBINING_ACCENT}n  `)).toEqual({ ok: true, value: 'Revisión' });
  });

  it.each([
    ['an empty text', ''],
    ['only spaces', '   \t '],
    ['only invisible marks', ZERO_WIDTH_SPACE.repeat(3)],
  ])('FR-05 asks for a title when it receives %s', (_case, text) => {
    expect(parseTaskTitle(text)).toEqual({ ok: false, code: 'TITLE_REQUIRED' });
  });

  it.each([
    ['120 letters', 'a'.repeat(120)],
    ['66 astronauts, which take 198 code points', ASTRONAUT.repeat(66)],
  ])('BR-04 accepts %s', (_case, text) => {
    expect(parseTaskTitle(text)).toEqual({ ok: true, value: text });
  });

  it.each([
    ['121 letters', 'a'.repeat(121)],
    ['67 astronauts, which take 201 code points', ASTRONAUT.repeat(67)],
  ])('BR-04 rejects %s', (_case, text) => {
    expect(parseTaskTitle(text)).toEqual({ ok: false, code: 'TITLE_TOO_LONG' });
  });

  it.each([
    ['a line break', 'one\ntwo'],
    ['a null character, which PostgreSQL cannot store', 'one\u0000two'],
    ['half an emoji', `one ${HALF_AN_EMOJI}`],
  ])('FR-05 rejects %s', (_case, text) => {
    expect(parseTaskTitle(text)).toEqual({ ok: false, code: 'TITLE_HAS_INVALID_CHARACTERS' });
  });
});

describe('parseTaskDescription', () => {
  it('FR-05 may be empty', () => {
    expect(parseTaskDescription('  ')).toEqual({ ok: true, value: '' });
  });

  it('FR-05 keeps its lines, written in any system', () => {
    expect(parseTaskDescription('uno\r\n\tdos\ntres')).toEqual({ ok: true, value: 'uno\n\tdos\ntres' });
  });

  it('BR-04 accepts 2000 characters and not one more', () => {
    expect(parseTaskDescription('a'.repeat(2000))).toMatchObject({ ok: true });
    expect(parseTaskDescription('a'.repeat(2001))).toEqual({ ok: false, code: 'DESCRIPTION_TOO_LONG' });
  });

  it('BR-04 accepts 4000 code points and not one more', () => {
    expect(parseTaskDescription(`${ASTRONAUT.repeat(1333)}a`)).toMatchObject({ ok: true });
    expect(parseTaskDescription(`${ASTRONAUT.repeat(1333)}ab`)).toEqual({ ok: false, code: 'DESCRIPTION_TOO_LONG' });
  });

  it('FR-05 rejects a null character', () => {
    expect(parseTaskDescription('one\u0000two')).toEqual({ ok: false, code: 'DESCRIPTION_HAS_INVALID_CHARACTERS' });
  });
});

describe('toSearchText', () => {
  it.each([
    ['REVISIÓN', 'revision'],
    ['Pingüino', 'pinguino'],
    ['AÑO', 'año'],
    ['ano', 'ano'],
    ['São Paulo', 'sao paulo'],
    ['100% _listo_', '100% _listo_'],
  ])('FR-06 turns «%s» into «%s»', (text, expected) => {
    expect(toSearchText(text)).toBe(expected);
  });
});

describe('parseSearch', () => {
  it('FR-06 a blank search does not filter', () => {
    expect(parseSearch('   ')).toEqual({ ok: true, value: undefined });
  });

  it('FR-06 folds the text in the same way as the title', () => {
    expect(parseSearch(' Reunión ')).toEqual({ ok: true, value: 'reunion' });
  });

  it('FR-06 rejects what no title can contain', () => {
    expect(parseSearch('a'.repeat(200))).toMatchObject({ ok: true });
    expect(parseSearch('a'.repeat(201))).toEqual({ ok: false, code: 'SEARCH_TOO_LONG' });
    expect(parseSearch('one\u0000two')).toEqual({ ok: false, code: 'SEARCH_HAS_INVALID_CHARACTERS' });
  });
});
