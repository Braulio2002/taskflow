import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_FAILURE_CODES, type Report, type ReportId } from '../domain/report.ts';
import { ReportsHarness, RESULT, SECOND } from './support/reports-harness.ts';

const FAILED = { type: 'failed', code: 'GENERATION_FAILED' } as const;

let harness: ReportsHarness;
let report: Report;
beforeEach(async () => {
  harness = new ReportsHarness();
  report = await harness.request();
  harness.advance(2 * SECOND);
});

describe('RecordReportAnswer', () => {
  it('FR-14 saves the result and when it was calculated', async () => {
    const calculatedAt = new Date('2026-12-29T14:00:01.000Z');
    expect(await harness.answer(report, { type: 'generated', result: RESULT, calculatedAt })).toBe(true);
    expect(harness.stored(report.id)).toEqual({
      ...report,
      status: 'ready',
      result: RESULT,
      calculatedAt,
      readyAt: harness.now,
    });
  });

  it('FR-15 saves why it could not be generated', async () => {
    expect(await harness.answer(report, FAILED)).toBe(true);
    expect(harness.stored(report.id)).toEqual({
      ...report,
      status: 'failed',
      failureCode: 'GENERATION_FAILED',
      failedAt: harness.now,
    });
  });

  it('FR-14 a repeated answer changes nothing', async () => {
    await harness.answer(report);
    const stored = harness.stored(report.id);
    harness.advance(SECOND);
    expect(await harness.answer(report)).toBe(false);
    expect(await harness.answer(report, FAILED)).toBe(false);
    expect(harness.stored(report.id)).toEqual(stored);
  });

  it('FR-14 ignores the answer to an earlier request, or to a report that is gone', async () => {
    expect(await harness.answer({ ...report, sequence: report.sequence + 1 })).toBe(false);
    expect(await harness.answer({ ...report, sequence: report.sequence + 1 }, FAILED)).toBe(false);
    expect(await harness.answer({ ...report, id: 'another' as ReportId })).toBe(false);
    expect(harness.stored(report.id)).toEqual(report);
  });

  it('knows the three ways in which a report can fail', () => {
    expect(REPORT_FAILURE_CODES).toEqual(['REPORT_TIMED_OUT', 'GENERATION_FAILED', 'COPY_INCOMPLETE']);
  });
});

describe('RecordReportAnswer when the answer is late', () => {
  it('FR-15 a result that arrives late still counts, because it is the one the person asked for', async () => {
    harness.advance(60 * SECOND);
    const next = await harness.request();
    expect(harness.stored(report.id).status).toBe('failed');
    expect(await harness.answer(report)).toBe(true);
    expect(harness.stored(report.id).status).toBe('ready');
    expect(harness.stored(next.id).status).toBe('in_progress');
  });

  it('FR-15 a failure that arrives late does not replace the one that the person already saw', async () => {
    harness.advance(60 * SECOND);
    expect(await harness.answer(report, FAILED)).toBe(false);
    expect(harness.stored(report.id)).toEqual(report);
  });

  it('FR-15 nor if another report was requested in the meantime', async () => {
    harness.advance(60 * SECOND);
    await harness.request();
    expect(await harness.answer(report, FAILED)).toBe(false);
    expect(harness.stored(report.id)).toMatchObject({ failureCode: 'REPORT_TIMED_OUT' });
  });
});
