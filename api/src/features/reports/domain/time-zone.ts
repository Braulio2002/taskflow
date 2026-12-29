import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';

/** Un nombre de la base de zonas horarias, como `America/Lima`. */
export type TimeZone = Branded<string, 'TimeZone'>;

export const TIME_ZONE_MAX_LENGTH = 64;

/** Devuelve el nombre con sus mayúsculas correctas, porque el worker sí las distingue. */
export function parseTimeZone(text: string): Parsed<TimeZone, 'TIME_ZONE_UNKNOWN'> {
  // JavaScript también acepta un desfase, como «+05:00», y ese no lo entiende el worker.
  if (!/^[a-z]/i.test(text) || text.length > TIME_ZONE_MAX_LENGTH) return { ok: false, code: 'TIME_ZONE_UNKNOWN' };
  try {
    const { timeZone } = new Intl.DateTimeFormat('en', { timeZone: text }).resolvedOptions();
    // La base oficial las retiró, y el worker no las conoce. JavaScript las conserva.
    if (timeZone.startsWith('SystemV/')) return { ok: false, code: 'TIME_ZONE_UNKNOWN' };
    return { ok: true, value: timeZone as TimeZone };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, code: 'TIME_ZONE_UNKNOWN' };
    throw error;
  }
}
