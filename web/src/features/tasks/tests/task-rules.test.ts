import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { checkContent, NO_PROBLEMS } from '../model/task-content.ts';
import { toTaskGroups } from '../model/task-groups.ts';
import { NEXT_STATUS } from '../model/task-status.ts';
import {
  findDescriptionProblem,
  findTitleProblem,
  normalizeDescription,
  normalizeTitle,
  toSearchTerm,
} from '../model/task-text.ts';
import { elapsedMs, progressPercent } from '../model/task-time.ts';
import type { Task } from '../types/task.ts';

const ASTRONAUT = '👩‍🚀';
const HOUR_MS = 3_600_000;
const createdAt = new Date('2026-12-28T09:00:00Z');
const base = { id: 'any', title: 'Comprar pan', description: '', version: 1, createdAt };

describe('BR-04 the title', () => {
  test.each([
    ['one letter', 'a', undefined],
    ['120 letters', 'a'.repeat(120), undefined],
    ['121 letters', 'a'.repeat(121), 'TITLE_TOO_LONG'],
    ['66 emojis of three code points', ASTRONAUT.repeat(66), undefined],
    ['67 emojis of three code points', ASTRONAUT.repeat(67), 'TITLE_TOO_LONG'],
    ['nothing', '', 'TITLE_REQUIRED'],
    ['only spaces', ' \u00a0\u3000', 'TITLE_REQUIRED'],
    ['only marks that are not seen', '\u200b\u200d\ufeff', 'TITLE_REQUIRED'],
    ['a control character', 'Comprar\u0007pan', 'TITLE_HAS_INVALID_CHARACTERS'],
    ['a tab', 'Comprar\tpan', 'TITLE_HAS_INVALID_CHARACTERS'],
    ['half of an emoji', 'Comprar \ud83d', 'TITLE_HAS_INVALID_CHARACTERS'],
  ])('with %s', (_case, title, problem) => {
    expect(findTitleProblem(title)).toBe(problem);
  });

  test('joins each letter with its accent, and lines pasted with it', () => {
    expect(normalizeTitle('  Revisar el camio\u0301n \r\n\n  de reparto  ')).toBe('Revisar el camión de reparto');
  });
});

describe('BR-04 the description', () => {
  test.each([
    ['nothing', '', undefined],
    ['2000 letters', 'a'.repeat(2000), undefined],
    ['2001 letters', 'a'.repeat(2001), 'DESCRIPTION_TOO_LONG'],
    ['1333 emojis of three code points', ASTRONAUT.repeat(1333), undefined],
    ['1334 emojis of three code points', ASTRONAUT.repeat(1334), 'DESCRIPTION_TOO_LONG'],
    ['lines and tabs', 'Pan\n\tdos\n\tintegrales', undefined],
    ['a control character', 'Pan\u0000', 'DESCRIPTION_HAS_INVALID_CHARACTERS'],
  ])('with %s', (_case, description, problem) => {
    expect(findDescriptionProblem(description)).toBe(problem);
  });

  test('keeps its lines, written as the API writes them', () => {
    expect(normalizeDescription(' Pan\r\ndos cafe\u0301s ')).toBe('Pan\ndos cafés');
  });
});

describe('BR-04 what is written', () => {
  test('is sent as the API will keep it', () => {
    expect(checkContent({ title: ' Comprar\npan ', description: ' Dos\r\nintegrales ' })).toEqual({
      content: { title: 'Comprar pan', description: 'Dos\nintegrales' },
      problems: NO_PROBLEMS,
    });
  });

  test('says what to correct with the codes that the API uses', () => {
    expect(checkContent({ title: ' ', description: 'a'.repeat(2001) }).problems).toEqual({
      title: 'TITLE_REQUIRED',
      description: 'DESCRIPTION_TOO_LONG',
    });
  });
});

test('BR-04 a text that was already put in order does not change again', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'grapheme' }), (text) => {
      const title = normalizeTitle(text);
      const description = normalizeDescription(text);
      expect([normalizeTitle(title), normalizeDescription(description)]).toEqual([title, description]);
    }),
  );
});

describe('FR-06 what is searched', () => {
  test('leaves out what no title can have', () => {
    expect(toSearchTerm(' pan\u0007\tdulce ')).toBe('pandulce');
  });

  test('never goes over what the API accepts, and never breaks an emoji', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (text) => {
        const term = toSearchTerm(text);
        expect(Array.from(term).length).toBeLessThanOrEqual(200);
        expect(term).toBe(term.trim());
        expect(term).not.toMatch(/\p{Cs}/u);
      }),
    );
  });
});

describe('FR-07 how long a task takes', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const pending: Task = { ...base, status: 'pending' };
  const inProgress: Task = { ...base, status: 'in_progress', startedAt: new Date('2026-12-28T11:00:00Z') };
  const completed: Task = { ...base, status: 'completed', completedAt: new Date('2026-12-28T11:30:00Z') };

  test.each([
    ['a pending one waits since it was created', pending, 3],
    ['one in progress counts since it was started', inProgress, 1],
    ['BR-03 a completed one took since it was created', completed, 2.5],
  ])('%s', (_case, task, hours) => {
    expect(elapsedMs(task, now)).toBe(hours * HOUR_MS);
  });

  test('a clock that is behind does not give a negative time', () => {
    expect(elapsedMs(pending, new Date('2026-12-28T08:59:00Z'))).toBe(0);
  });

  test.each([
    ['half of the average', 50, 100, 50],
    ['a third', 1, 3, 33],
    ['more than the average', 300, 100, 100],
    ['BR-08 no average yet', 50, undefined, 0],
    ['an average of zero', 50, 0, 0],
  ])('the ring with %s', (_case, elapsed, average, percent) => {
    expect(progressPercent(elapsed, average)).toBe(percent);
  });
});

test('BR-01 the main step of each status is one that the API accepts', () => {
  expect(NEXT_STATUS).toEqual({ pending: 'in_progress', in_progress: 'completed', completed: 'in_progress' });
});

describe('FR-06 the groups', () => {
  const list = (length: number): Task[] =>
    Array.from({ length }, (_item, index) => ({ ...base, id: String(index), status: 'pending' }));
  const counts = { in_progress: 8, pending: 9, completed: 4 };
  const tasks = { in_progress: list(8), pending: list(9), completed: list(4) };
  const describeGroups = (options: Partial<Parameters<typeof toTaskGroups>[0]>) =>
    toTaskGroups({ counts, tasks, only: undefined, isSearching: false, ...options }).map((group) => [
      group.status,
      group.tasks.length,
      group.total,
      group.isPreview,
    ]);

  test('show all in progress, six pending and none of the completed', () => {
    expect(describeGroups({})).toEqual([
      ['in_progress', 8, 8, false],
      ['pending', 6, 9, true],
      ['completed', 0, 4, true],
    ]);
  });

  test('with six pending there is nothing else to see', () => {
    expect(describeGroups({ counts: { ...counts, pending: 6 }, tasks: { ...tasks, pending: list(6) } })[1]).toEqual([
      'pending',
      6,
      6,
      false,
    ]);
  });

  test('a group without tasks does not take room', () => {
    expect(describeGroups({ counts: { in_progress: 0, pending: 9, completed: 0 } })).toEqual([['pending', 6, 9, true]]);
  });

  test('a search shows all that it found', () => {
    expect(describeGroups({ isSearching: true })).toEqual([
      ['in_progress', 8, 8, false],
      ['pending', 9, 9, false],
      ['completed', 4, 4, false],
    ]);
  });

  test('a group on its own is shown complete, and also when it is empty', () => {
    expect(describeGroups({ only: 'completed' })).toEqual([['completed', 4, 4, false]]);
    expect(
      describeGroups({ only: 'completed', counts: { ...counts, completed: 0 }, tasks: { ...tasks, completed: [] } }),
    ).toEqual([['completed', 0, 0, false]]);
  });
});
