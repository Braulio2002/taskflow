import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { FileDeletionJournal } from '../infrastructure/file-deletion-journal.ts';

const FIRST = '01980f4e-5c00-7a10-8000-000000000001' as UserId;
const SECOND = '01980f4e-5c00-7a10-8000-000000000002' as UserId;
const NOW = new Date('2026-12-28T14:55:07.250Z');

let folder: string;
let path: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'taskflow-deletions-'));
  path = join(folder, 'accounts.log');
});
afterEach(async () => {
  await rm(folder, { recursive: true });
});

describe('FileDeletionJournal', () => {
  it('writes one line per account with the date and the id, and nothing else', async () => {
    const journal = new FileDeletionJournal(path);

    await journal.add(FIRST, NOW);
    await journal.add(SECOND, NOW);

    await expect(readFile(path, 'utf8')).resolves.toBe(
      `2026-12-28T14:55:07.250Z ${FIRST}\n2026-12-28T14:55:07.250Z ${SECOND}\n`,
    );
    await expect(journal.list()).resolves.toEqual([FIRST, SECOND]);
  });

  it('keeps the first line when the same account is written down again', async () => {
    const journal = new FileDeletionJournal(path);

    await journal.add(FIRST, NOW);
    await journal.add(FIRST, new Date('2027-01-05T10:00:00.000Z'));

    await expect(readFile(path, 'utf8')).resolves.toBe(`2026-12-28T14:55:07.250Z ${FIRST}\n`);
  });

  it('fails when there is no list, instead of taking it for an empty one', async () => {
    await expect(new FileDeletionJournal(path).list()).rejects.toThrow('There is no list of deleted accounts');
  });

  it('accepts a list without accounts', async () => {
    await writeFile(path, '');

    await expect(new FileDeletionJournal(path).list()).resolves.toEqual([]);
  });

  it('stops at a line it does not understand instead of skipping an account', async () => {
    await writeFile(path, `2026-12-28T14:55:07.250Z ${FIRST}\n2026-12-28T14:55\n`);

    await expect(new FileDeletionJournal(path).list()).rejects.toThrow('Invalid line 2');
  });

  it('fails when the file cannot be read', async () => {
    await expect(new FileDeletionJournal(folder).list()).rejects.toThrow('EISDIR');
  });
});
