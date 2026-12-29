import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import {
  countCodePoints,
  countVisibleCharacters,
  INVALID_CHARACTER,
  isBlank,
  normalizeText,
} from '../../../shared/domain/text.ts';

export type TaskTitle = Branded<string, 'TaskTitle'>;
export type TaskDescription = Branded<string, 'TaskDescription'>;

/** BR-04: lo que ve la persona, y lo que ocupa. Una familia de emojis cuenta uno y ocupa siete. */
export const TITLE_LIMITS = { characters: 120, codePoints: 200 } as const;
export const DESCRIPTION_LIMITS = { characters: 2000, codePoints: 4000 } as const;

function isTooLong(text: string, limits: { readonly characters: number; readonly codePoints: number }): boolean {
  return countCodePoints(text) > limits.codePoints || countVisibleCharacters(text) > limits.characters;
}

export function parseTaskTitle(
  text: string,
): Parsed<TaskTitle, 'TITLE_REQUIRED' | 'TITLE_TOO_LONG' | 'TITLE_HAS_INVALID_CHARACTERS'> {
  const title = normalizeText(text).trim();
  if (isBlank(title)) return { ok: false, code: 'TITLE_REQUIRED' };
  if (INVALID_CHARACTER.test(title)) return { ok: false, code: 'TITLE_HAS_INVALID_CHARACTERS' };
  if (isTooLong(title, TITLE_LIMITS)) return { ok: false, code: 'TITLE_TOO_LONG' };
  return { ok: true, value: title as TaskTitle };
}

/** A diferencia del título, admite saltos de línea y tabuladores. */
export function parseTaskDescription(
  text: string,
): Parsed<TaskDescription, 'DESCRIPTION_TOO_LONG' | 'DESCRIPTION_HAS_INVALID_CHARACTERS'> {
  const description = normalizeText(text.replaceAll('\r\n', '\n')).trim();
  if (INVALID_CHARACTER.test(description.replaceAll(/[\n\t]/g, ''))) {
    return { ok: false, code: 'DESCRIPTION_HAS_INVALID_CHARACTERS' };
  }
  if (isTooLong(description, DESCRIPTION_LIMITS)) return { ok: false, code: 'DESCRIPTION_TOO_LONG' };
  return { ok: true, value: description as TaskDescription };
}
