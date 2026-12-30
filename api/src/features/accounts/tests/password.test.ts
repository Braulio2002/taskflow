import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNewPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../domain/password.ts';

/** Texto variado y sin un patrón conocido, del largo pedido. */
const varied = (length: number): string => 'rio-Kañete/7 mesa gris '.repeat(10).slice(0, length);

describe('parseNewPassword', () => {
  it('FR-01 accepts from 12 to 128 characters', () => {
    expect(parseNewPassword(varied(PASSWORD_MIN_LENGTH)).ok).toBe(true);
    expect(parseNewPassword(varied(PASSWORD_MAX_LENGTH)).ok).toBe(true);
  });

  it('FR-01 rejects one character less or one more', () => {
    expect(parseNewPassword(varied(PASSWORD_MIN_LENGTH - 1))).toEqual({ ok: false, code: 'PASSWORD_TOO_SHORT' });
    expect(parseNewPassword(varied(PASSWORD_MAX_LENGTH + 1))).toEqual({ ok: false, code: 'PASSWORD_TOO_LONG' });
  });

  it('FR-01 keeps the spaces the person typed', () => {
    const typed = ' luna sobre el Rimac ';
    expect(parseNewPassword(typed)).toEqual({ ok: true, value: typed });
  });
});

describe('parseNewPassword with a common password', () => {
  it.each([
    '123456789012',
    '210987654321',
    'aaaaaaaaaaaa',
    'abcabcabcabc',
    'qwertyuiopas',
    'Password1234',
    'Contraseña2026!',
    'passwordpassword',
    'AlianzaLima1901',
    'TaskFlow-2026',
    '1qaz2wsx3edc',
    'abcdefabcdef',
    'Passw0rd2026!',
    'defg-20260517',
  ])('FR-01 rejects the common password %s', (text) => {
    expect(parseNewPassword(text)).toEqual({ ok: false, code: 'PASSWORD_TOO_COMMON' });
  });

  it.each([
    'caballo grapa correcto',
    'Miraflores#limón9',
    'мояпарольдлинная',
    '7492-0183-5561',
    'peru limon azul',
    'def-20260517',
  ])('FR-01 accepts %s, which is not a known pattern', (text) => {
    expect(parseNewPassword(text).ok).toBe(true);
  });
});

describe('parseNewPassword with any text', () => {
  it('FR-02 reads the same password no matter how the keyboard sends its accents', () => {
    const password = 'canción de la luna';
    expect(parseNewPassword(password.normalize('NFD'))).toEqual({ ok: true, value: password.normalize('NFC') });
  });

  it('FR-01 answers for any text without failing', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 200 }), (text) => {
        expect(parseNewPassword(text)).toHaveProperty('ok');
      }),
    );
  });
});
