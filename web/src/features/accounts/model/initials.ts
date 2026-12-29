/** «Marisol Quispe» → «MQ». Con un solo nombre queda una letra. */
export function toInitials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word.normalize('NFC')).at(0) ?? '')
    .join('')
    .toLocaleUpperCase('es-PE');
}
