import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SearchText } from '../domain/search-text.ts';
import type { TaskId } from '../domain/task.ts';
import { CURSOR_MAX_LENGTH, isCursorOf, parseTaskCursor, toTaskCursor } from '../presentation/task-cursor.ts';

const encode = (text: string): string => Buffer.from(text).toString('base64url');
const id = '0193f0a0-0000-7000-8000-000000000001' as TaskId;
const search = 'informe' as SearchText;

describe('task cursor', () => {
  it('FR-06 comes back as the same position', () => {
    const anyDate = fc.date({ min: new Date(0), max: new Date(8.64e15), noInvalidDate: true });
    fc.assert(
      fc.property(anyDate, fc.uuid(), (createdAt, taskId) => {
        const position = { createdAt, id: taskId as TaskId };
        const cursor = toTaskCursor(position, { status: 'pending', search });
        expect(cursor.length).toBeLessThanOrEqual(CURSOR_MAX_LENGTH);
        expect(parseTaskCursor(cursor)).toMatchObject({ ok: true, value: { position } });
      }),
    );
  });

  it('FR-06 belongs only to the filter it was made with', () => {
    const parsed = parseTaskCursor(toTaskCursor({ createdAt: new Date(0), id }, { status: 'pending', search }));
    if (!parsed.ok) throw new Error('The cursor should be valid');
    expect(isCursorOf(parsed.value, { status: 'pending', search })).toBe(true);
    expect(isCursorOf(parsed.value, { status: 'completed', search })).toBe(false);
    expect(isCursorOf(parsed.value, { status: 'pending', search: undefined })).toBe(false);
  });

  it.each([
    ['an empty text', ''],
    ['something that is not JSON', 'abc'],
    ['another shape', encode('{"id":1}')],
    ['an identifier that is not one', encode('[1,"x","y"]')],
    ['a date that does not exist', encode(`[8640000000000001,"${id}","y"]`)],
    ['a very long text', encode(`[1,"${id}","${'y'.repeat(100)}"]`)],
  ])('FR-06 rejects %s', (_case, cursor) => {
    expect(parseTaskCursor(cursor)).toEqual({ ok: false, code: 'CURSOR_INVALID' });
  });
});
