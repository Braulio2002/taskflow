import { describe, expect, test } from 'vitest';
import { formatDuration } from '../time/format-duration.ts';
import { formatMoment } from '../time/format-moment.ts';

const MINUTE_MS = 60_000;
/** El espacio que no se parte entre dos renglones se escribe aquí como uno común. */
const withPlainSpaces = (text: string): string => text.replaceAll('\u00a0', ' ');

describe('FR-07 a time is written with its two largest units', () => {
  test.each([
    [0, '0 min'],
    [0.4, '0 min'],
    [45, '45 min'],
    [59.5, '1 h'],
    [60, '1 h'],
    [200, '3 h 20 min'],
    [1439, '23 h 59 min'],
    [1440, '1 d'],
    [1440 + 59, '1 d'],
    [1440 + 240, '1 d 4 h'],
    [30 * 1440, '30 d'],
  ])('%d minutes', (minutes, text) => {
    expect(withPlainSpaces(formatDuration(minutes * MINUTE_MS))).toBe(text);
  });

  test('and never breaks between two lines', () => {
    expect(formatDuration(200 * MINUTE_MS)).not.toContain(' ');
  });
});

describe('FR-07 a date says what is needed to know when it was', () => {
  const now = new Date(2026, 11, 28, 9, 20);

  test.each([
    ['today', new Date(2026, 11, 28, 0, 5), 'hoy, 00:05'],
    ['this month', new Date(2026, 11, 24, 10, 2), 'jue 24, 10:02'],
    ['another month', new Date(2026, 10, 28, 16, 0), '28 nov, 16:00'],
    ['another year', new Date(2025, 11, 28, 9, 20), '28 dic 2025, 09:20'],
  ])('%s', (_case, date, text) => {
    expect(formatMoment(date, now)).toBe(text);
  });
});
