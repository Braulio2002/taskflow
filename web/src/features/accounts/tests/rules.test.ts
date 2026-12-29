import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { toInitials } from '../model/initials.ts';
import { countCharacters } from '../model/password.rules.ts';
import { toInternalPath } from '../model/return-path.ts';
import { describeFieldProblem } from '../utils/describe-field-problem.ts';

test.each([
  ['Marisol Quispe', 'MQ'],
  ['Ana', 'A'],
  ['María del Carmen Ñahui', 'MD'],
  ['ñusta  íñigo', 'ÑÍ'],
  ['e\u0301lida', 'É'],
])('the initials of «%s» are %s', (name, initials) => {
  expect(toInitials(name)).toBe(initials);
});

test('a letter with its accent counts as one, however the keyboard sends it', () => {
  expect(countCharacters('canción')).toBe(7);
  expect(countCharacters('cancio\u0301n')).toBe(7);
  expect(countCharacters('🙂')).toBe(1);
});

describe('FR-04 the way back after signing in', () => {
  test.each(['/tasks', '/tasks?search=caf%C3%A9&status=done', '/tasks/12#notes'])('accepts %s', (path) => {
    expect(toInternalPath(path)).toBe(path);
  });

  test.each([
    null,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/.//evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    'https://[',
  ])('goes home with %j', (value) => {
    expect(toInternalPath(value)).toBe('/');
  });

  test('whatever arrives, it never leaves TaskFlow', () => {
    const piece = fc.constantFrom(
      '/',
      '\\',
      '.',
      '..',
      '\t',
      '\n',
      ':',
      '@',
      '?',
      '#',
      'evil.example',
      'https:',
      '%2f',
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 8 }), (pieces) => {
        const target = new URL(toInternalPath(pieces.join('')), 'https://taskflow.example');
        expect(target.origin).toBe('https://taskflow.example');
      }),
    );
  });
});

describe('FR-01 the text of a field problem', () => {
  test.each([
    ['seven77', 'Le faltan 5 caracteres: usa 12 o más.'],
    ['eleven-1111', 'Le falta 1 carácter: usa 12 o más.'],
  ])('counts what is missing in «%s»', (password, text) => {
    expect(describeFieldProblem('PASSWORD_TOO_SHORT', password)).toBe(text);
  });

  test('a code that the web does not know still says something', () => {
    expect(describeFieldProblem('BRAND_NEW_CODE', '')).toBe('Revisa lo que escribiste aquí.');
  });
});
