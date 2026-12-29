import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { toScene } from '../model/report-scene.ts';
import { toSteps } from '../model/report-steps.ts';
import { toShare } from '../model/share.ts';
import type { FailedReport, ReadyReport, ReportInProgress } from '../types/report.ts';

const at = (seconds: number): Date => new Date(Date.UTC(2026, 11, 28, 21, 42, seconds));
const base = { id: 'report', requestedAt: at(7), correlationId: '2b8e40d7' };
const result = { total: 24, pending: 9, inProgress: 4, completed: 11, averageMs: 1000, slowest: [] };
const inProgress: ReportInProgress = { ...base, status: 'in_progress', expiresAt: at(37) };
const ready: ReadyReport = { ...base, status: 'ready', calculatedAt: at(8), readyAt: at(9), result, changedTasks: 0 };
const failed: FailedReport = { ...base, status: 'failed', failedAt: at(37), failureCode: 'REPORT_TIMED_OUT' };

describe('FR-18 what the page shows', () => {
  test('is the last report, whatever its status', () => {
    expect(toScene(inProgress)).toEqual({ kind: 'generating', report: inProgress });
    expect(toScene(ready)).toEqual({ kind: 'ready', report: ready });
    expect(toScene(failed)).toEqual({ kind: 'failed', report: failed });
  });

  test('is an invitation to generate one if there is none', () => {
    expect(toScene(null)).toEqual({ kind: 'none' });
  });

  test('of a report without any task depends on having created one since', () => {
    const empty: ReadyReport = { ...ready, result: { ...result, total: 0, completed: 0 } };

    expect(toScene(empty)).toEqual({ kind: 'no-tasks' });
    expect(toScene({ ...empty, changedTasks: 1 })).toEqual({ kind: 'none' });
  });
});

describe('FR-13 the steps of a report', () => {
  test('in progress: what is done, what is being done and what is left', () => {
    expect(toSteps(inProgress)).toEqual([
      { kind: 'requested', at: at(7) },
      { kind: 'calculating' },
      { kind: 'not-ready' },
    ]);
  });

  test('ready: each one with its hour, and how many tasks were reviewed', () => {
    expect(toSteps(ready)).toEqual([
      { kind: 'requested', at: at(7) },
      { kind: 'calculated', at: at(8), reviewedTasks: 24 },
      { kind: 'ready', at: at(9) },
    ]);
  });

  test('FR-15 without an answer in time: how long it was waited', () => {
    expect(toSteps(failed)).toEqual([
      { kind: 'requested', at: at(7) },
      { kind: 'not-calculated', at: at(37), unansweredSeconds: 30 },
      { kind: 'not-ready' },
    ]);
  });

  test.each(['GENERATION_FAILED', 'COPY_INCOMPLETE'] as const)('FR-15 %s is not a matter of time', (failureCode) => {
    expect(toSteps({ ...failed, failureCode })[1]).toEqual({
      kind: 'not-calculated',
      at: at(37),
      unansweredSeconds: undefined,
    });
  });
});

describe('BR-03 the length of a bar', () => {
  test('is always between nothing and everything, and grows with the time', () => {
    const times = fc.uniqueArray(fc.nat(), { minLength: 2, maxLength: 20 });
    fc.assert(
      fc.property(times, (values) => {
        const sorted = values.toSorted((one, other) => other - one);
        const largest = sorted[0] ?? 0;
        const shares = sorted.map((value) => toShare(value, largest));

        expect(shares[0]).toBe(100);
        expect(shares.at(-1)).toBeGreaterThanOrEqual(0);
        expect(shares).toEqual(shares.toSorted((one, other) => other - one));
      }),
    );
  });

  test('is nothing if every task was completed at once', () => {
    expect(toShare(0, 0)).toBe(0);
  });
});
