/** Caracteres que una base o un CSV no saben guardar: los de control y las mitades sueltas de un emoji. */
export const INVALID_CHARACTER = /\p{Cc}|\p{Cs}/u;

// Ningún idioma pone más de 30 marcas sobre una letra: es también el límite de la norma UAX #15.
const TOO_MANY_MARKS = /\p{M}{31}/u;

/**
 * NFC une la letra con su tilde: «é» escrita de dos maneras se guarda de una sola. Una letra con miles de marcas queda
 * como llegó: ordenarlas ocuparía al servidor cerca de un segundo, y mientras tanto no atendería a nadie.
 */
export function normalizeText(text: string): string {
  return TOO_MANY_MARKS.test(text) ? text : text.normalize('NFC');
}

/** Lo mismo que cuenta `char_length` en la base. */
export function countCodePoints(text: string): number {
  return Array.from(text).length;
}
