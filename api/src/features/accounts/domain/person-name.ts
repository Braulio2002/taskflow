import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';

export type PersonName = Branded<string, 'PersonName'>;

/** En puntos de código, igual que `char_length` en la base (BR-04). */
export const NAME_MAX_LENGTH = 80;

const CONTROL_CHARACTER = /\p{Cc}|\p{Cs}/u;

export function parsePersonName(
  text: string,
): Parsed<PersonName, 'NAME_REQUIRED' | 'NAME_TOO_LONG' | 'NAME_HAS_INVALID_CHARACTERS'> {
  // NFC une la letra con su tilde: «é» escrita de dos maneras se guarda de una sola.
  const name = text.normalize('NFC').trim();
  if (name === '') return { ok: false, code: 'NAME_REQUIRED' };
  if (Array.from(name).length > NAME_MAX_LENGTH) return { ok: false, code: 'NAME_TOO_LONG' };
  if (CONTROL_CHARACTER.test(name)) return { ok: false, code: 'NAME_HAS_INVALID_CHARACTERS' };
  return { ok: true, value: name as PersonName };
}
