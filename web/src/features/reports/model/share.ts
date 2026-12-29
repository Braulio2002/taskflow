/** Qué parte de la mayor es, de 0 a 100. Si la mayor es 0 todas lo son, y ninguna barra tiene largo. */
export function toShare(value: number, largest: number): number {
  return largest === 0 ? 0 : (100 * value) / largest;
}
