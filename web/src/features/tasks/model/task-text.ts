/** BR-04: lo que ve la persona, y lo que ocupa. Los mismos topes que la API. */
export const TITLE_LIMITS = { characters: 120, codePoints: 200 } as const;
const DESCRIPTION_LIMITS = { characters: 2000, codePoints: 4000 } as const;

/** Los mismos códigos con los que responde la API. */
type TextProblem =
  | 'TITLE_REQUIRED'
  | 'TITLE_TOO_LONG'
  | 'TITLE_HAS_INVALID_CHARACTERS'
  | 'DESCRIPTION_TOO_LONG'
  | 'DESCRIPTION_HAS_INVALID_CHARACTERS';

// Los de control y las mitades sueltas de un emoji.
const INVALID_CHARACTER = /\p{Cc}|\p{Cs}/u;
// Un texto con solo espacios o marcas invisibles se ve vacío.
const VISIBLE_CHARACTER = /[^\p{Z}\p{Cf}]/u;

const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });

/** Lo que una persona cuenta como un carácter: «👩‍🚀» es uno, aunque por dentro sean tres. */
function countVisibleCharacters(text: string): number {
  return Array.from(graphemes.segment(text)).length;
}

function isTooLong(text: string, limits: { readonly characters: number; readonly codePoints: number }): boolean {
  return Array.from(text).length > limits.codePoints || countVisibleCharacters(text) > limits.characters;
}

/** NFC une la letra con su tilde. El título va en un renglón: los saltos de un texto pegado pasan a ser espacios. */
export function normalizeTitle(text: string): string {
  const lines = text.split(/[\r\n]+/).map((line) => line.trim());
  return lines.join(' ').normalize('NFC').trim();
}

export function normalizeDescription(text: string): string {
  return text.replaceAll('\r\n', '\n').normalize('NFC').trim();
}

export function findTitleProblem(title: string): TextProblem | undefined {
  if (!VISIBLE_CHARACTER.test(title)) return 'TITLE_REQUIRED';
  if (INVALID_CHARACTER.test(title)) return 'TITLE_HAS_INVALID_CHARACTERS';
  return isTooLong(title, TITLE_LIMITS) ? 'TITLE_TOO_LONG' : undefined;
}

/** A diferencia del título, puede quedar en blanco y admite saltos de línea y tabuladores. */
export function findDescriptionProblem(description: string): TextProblem | undefined {
  if (INVALID_CHARACTER.test(description.replaceAll(/[\n\t]/g, ''))) return 'DESCRIPTION_HAS_INVALID_CHARACTERS';
  return isTooLong(description, DESCRIPTION_LIMITS) ? 'DESCRIPTION_TOO_LONG' : undefined;
}

/** Lo que se busca. Ningún título tiene lo que aquí se quita, y así la API nunca rechaza una búsqueda. */
export function toSearchTerm(text: string): string {
  const searchable = Array.from(text.trim()).filter((character) => !INVALID_CHARACTER.test(character));
  return searchable.slice(0, TITLE_LIMITS.codePoints).join('').trim();
}
