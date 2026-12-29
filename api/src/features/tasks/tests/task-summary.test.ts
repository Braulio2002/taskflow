import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { averageResolutionSeconds } from '../domain/task-summary.ts';

interface SharedCase {
  readonly name: string;
  readonly resolutionsMs: readonly number[];
  readonly averageSeconds: number | null;
}

// Los mismos casos que prueba el worker: la pantalla y el reporte no pueden dar cifras distintas.
const file = new URL('../../../../../contracts/rules/average-resolution.json', import.meta.url);
const { cases } = JSON.parse(await readFile(file, 'utf8')) as { cases: SharedCase[] };

describe('averageResolutionSeconds', () => {
  it.each(cases)('BR-08 $name', ({ resolutionsMs, averageSeconds }) => {
    const total = resolutionsMs.reduce((sum, milliseconds) => sum + milliseconds, 0);
    expect(averageResolutionSeconds(total, resolutionsMs.length)).toBe(averageSeconds);
  });
});
