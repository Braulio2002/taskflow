/** PostgreSQL entrega los `bigint` como texto. Más allá de 2^53, un número de JavaScript perdería cifras en silencio. */
export function toSafeInteger(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new RangeError(`Not a safe integer: ${text}`);
  return value;
}
