import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { ApiError } from '../../../shared/services/api-error.ts';
import { correlationId } from '../../../tests/api.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { TaskView } from '../types/task.ts';
import { describeTextProblem, findContentProblems } from '../utils/content-problems.ts';
import { formatDay } from '../utils/format-day.ts';
import { formatDuration } from '../utils/format-duration.ts';
import { formatMoment } from '../utils/format-moment.ts';
import { isTaskId, readView, toAddress } from '../utils/task-address.ts';

const MINUTE_MS = 60_000;
/** El espacio que no se parte entre dos renglones se escribe aquí como uno común. */
const withPlainSpaces = (text: string): string => text.replaceAll('\u00a0', ' ');

test.each([
  [new Date(2026, 11, 28), 'Lunes 28 de diciembre'],
  [new Date(2026, 8, 2, 23, 59), 'Miércoles 2 de setiembre'],
])('writes the day the way it is said in Peru', (date, text) => {
  expect(formatDay(date)).toBe(text);
});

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

describe('FR-06 the address says what is seen', () => {
  test.each([
    ['', { search: undefined, status: undefined }],
    ['?search=', { search: '', status: undefined }],
    ['?status=pending', { search: undefined, status: 'pending' }],
    ['?status=archived', { search: undefined, status: undefined }],
    ['?search=pan&status=pending', { search: 'pan', status: undefined }],
  ])('reads «%s»', (query, view) => {
    expect(readView(query)).toEqual(view);
  });

  test('any text that is searched comes back the same', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (search) => {
        const view: TaskView = { search, status: undefined };
        expect(readView(new URL(toAddress(view), 'http://localhost').search)).toEqual(view);
      }),
    );
  });

  test('a task keeps the view that it was opened from', () => {
    const id = '019a5b1e-6c7d-7e8f-9a0b-000000000001';

    expect(toAddress({ search: undefined, status: 'pending' }, id)).toBe(`/tasks/${id}?status=pending`);
    expect(toAddress({ search: undefined, status: undefined })).toBe('/tasks');
  });

  test.each([
    ['019a5b1e-6c7d-7e8f-9a0b-000000000001', true],
    ['019A5B1E-6C7D-7E8F-9A0B-000000000001', true],
    ['019a5b1e-6c7d-7e8f-9a0b-0000000000012', false],
    ['summary', false],
    ['../sessions', false],
  ])('FR-11 «%s» can be the id of a task: %s', (text, isPossible) => {
    expect(isTaskId(text)).toBe(isPossible);
  });
});

describe('BR-04 the fields that the API rejected', () => {
  const rejected = (fields: { field: string; code: string }[]) =>
    new ApiError({
      kind: 'problem',
      status: 422,
      code: 'VALIDATION_FAILED',
      correlationId,
      fields,
      retryAfterSeconds: 0,
    });

  test('are each with its code', () => {
    const error = rejected([
      { field: 'version', code: 'VERSION_INVALID' },
      { field: 'description', code: 'DESCRIPTION_TOO_LONG' },
    ]);

    expect(findContentProblems(error)).toEqual({ title: undefined, description: 'DESCRIPTION_TOO_LONG' });
  });

  test.each([
    ['another field', rejected([{ field: 'version', code: 'VERSION_INVALID' }])],
    ['another failure', new TypeError('x is undefined')],
  ])('are none with %s', (_case, error) => {
    expect(findContentProblems(error)).toBeUndefined();
  });

  test.each([
    [undefined, undefined],
    ['TITLE_TOO_LONG', 'El título es muy largo. Usa 120 caracteres o menos.'],
    ['TITLE_FORBIDDEN', 'Revisa lo que escribiste aquí.'],
  ])('the code %s is explained', (code, text) => {
    expect(describeTextProblem(code)).toBe(text);
  });
});

test.each([
  [1, 'Ver la tarea pendiente'],
  [9, 'Ver las 9 pendientes'],
])('NFR-06 the link to see %i pending tasks makes sense on its own', (count, text) => {
  expect(`${tasksTexts.seeAll(count)} ${tasksTexts.seeAllOf.pending(count)}`).toBe(text);
});
