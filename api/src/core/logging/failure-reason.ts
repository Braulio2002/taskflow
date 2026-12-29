/**
 * El motivo de un fallo en una línea. Los errores de `pg` traen consigo la conexión, con datos que no deben ir a un
 * registro. Y cuando fallan todas las direcciones de un nombre, el mensaje llega vacío y solo queda el código.
 */
export function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = 'code' in error ? String(error.code) : '';
  return [code, error.message].filter(Boolean).join(': ') || error.name;
}
