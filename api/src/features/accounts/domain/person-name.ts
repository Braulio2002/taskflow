import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import { countCodePoints, INVALID_CHARACTER, normalizeText } from '../../../shared/domain/text.ts';

export type PersonName = Branded<string, 'PersonName'>;

/** En puntos de código, igual que `char_length` en la base (BR-04). */
export const NAME_MAX_LENGTH = 80;

export function parsePersonName(
  text: string,
): Parsed<PersonName, 'NAME_REQUIRED' | 'NAME_TOO_LONG' | 'NAME_HAS_INVALID_CHARACTERS'> {
  const name = normalizeText(text).trim();
  if (name === '') return { ok: false, code: 'NAME_REQUIRED' };
  if (countCodePoints(name) > NAME_MAX_LENGTH) return { ok: false, code: 'NAME_TOO_LONG' };
  if (INVALID_CHARACTER.test(name)) return { ok: false, code: 'NAME_HAS_INVALID_CHARACTERS' };
  return { ok: true, value: name as PersonName };
}
