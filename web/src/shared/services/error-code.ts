/** Lo que ve la persona: el inicio del `correlationId`, que alcanza para buscarlo en los registros del servidor. */
export function toErrorCode(correlationId: string): string {
  const start = correlationId.slice(0, 8).toUpperCase();
  return `${start.slice(0, 4)}-${start.slice(4)}`;
}
