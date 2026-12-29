import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import { countCodePoints, INVALID_CHARACTER } from '../../../shared/domain/text.ts';
import { TITLE_LIMITS } from './task-text.ts';

/** Un texto sin tildes ni mayúsculas. El título se guarda también así, y lo que se busca pasa por la misma función. */
export type SearchText = Branded<string, 'SearchText'>;

// Con cada tilde separada de su letra, se quitan todas menos la de la ñ: «ano» no encuentra «año» (FR-06).
const ACCENT_EXCEPT_ENYE = /[\u0300-\u0302\u0304-\u036f]|(?<!n)\u0303/g;

export function toSearchText(text: string): SearchText {
  return text.toLowerCase().normalize('NFD').replaceAll(ACCENT_EXCEPT_ENYE, '').normalize('NFC') as SearchText;
}

/** Sin texto no hay filtro. Un texto que ningún título puede contener se rechaza antes de llegar a la base. */
export function parseSearch(
  text: string,
): Parsed<SearchText | undefined, 'SEARCH_TOO_LONG' | 'SEARCH_HAS_INVALID_CHARACTERS'> {
  const search = text.trim();
  if (countCodePoints(search) > TITLE_LIMITS.codePoints) return { ok: false, code: 'SEARCH_TOO_LONG' };
  if (INVALID_CHARACTER.test(search)) return { ok: false, code: 'SEARCH_HAS_INVALID_CHARACTERS' };
  return { ok: true, value: toSearchText(search) || undefined };
}
