const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;
/** Un espacio que no se parte entre dos renglones. */
const NBSP = '\u00a0';

/** En las dos unidades más grandes: «1 d 4 h», «3 h 20 min», «45 min». */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / MS_PER_MINUTE);
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;

  const units = days > 0 ? ([days, 'd', hours, 'h'] as const) : ([hours, 'h', rest, 'min'] as const);
  const [large, largeUnit, small, smallUnit] = units;
  const parts = [];
  if (large > 0) parts.push(large, largeUnit);
  if (small > 0 || large === 0) parts.push(small, smallUnit);
  return parts.join(NBSP);
}
