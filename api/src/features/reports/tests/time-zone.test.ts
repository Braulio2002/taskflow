import { describe, expect, it } from 'vitest';
import { parseTimeZone, TIME_ZONE_MAX_LENGTH } from '../domain/time-zone.ts';

describe('parseTimeZone', () => {
  it.each([
    ['America/Lima', 'America/Lima'],
    ['america/lima', 'America/Lima'],
    ['UTC', 'UTC'],
  ])('FR-13 reads %s as %s', (text, timeZone) => {
    expect(parseTimeZone(text)).toEqual({ ok: true, value: timeZone });
  });

  it.each([
    ['empty', ''],
    ['of a place that does not exist', 'America/Macondo'],
    ['that is an offset, which the worker does not understand', '+05:00'],
    ['that was retired, and only JavaScript still knows', 'systemv/est5edt'],
    ['that is a path', '../../etc/passwd'],
    ['that is too long', 'A'.repeat(TIME_ZONE_MAX_LENGTH + 1)],
  ])('FR-13 rejects a time zone %s', (_case, text) => {
    expect(parseTimeZone(text)).toEqual({ ok: false, code: 'TIME_ZONE_UNKNOWN' });
  });
});
