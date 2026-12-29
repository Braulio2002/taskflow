export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** Se cuenta igual que en la API: «é» vale uno, aunque el teclado la mande como dos. */
export function countCharacters(text: string): number {
  return Array.from(text.normalize('NFC')).length;
}
