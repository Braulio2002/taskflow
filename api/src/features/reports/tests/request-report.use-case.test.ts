import { beforeEach, describe, expect, it } from 'vitest';
import { TooManyReportsError } from '../domain/reports.errors.ts';
import { REPORTS_PER_HOUR, ReportsHarness, SECOND } from './support/reports-harness.ts';

let harness: ReportsHarness;
beforeEach(() => {
  harness = new ReportsHarness();
});

describe('RequestReport', () => {
  it('FR-13 saves the request and tells the worker, with thirty seconds to answer', async () => {
    const report = await harness.request();
    const expiresAt = new Date('2026-12-29T14:00:30.000Z');
    expect(harness.stored(report.id)).toEqual(report);
    expect(report).toMatchObject({ status: 'in_progress', sequence: 1, correlationId: 'tracking-code', expiresAt });
    expect(harness.store.events).toEqual([
      {
        type: 'report.requested',
        taskId: null,
        occurredAt: harness.now,
        data: { reportId: report.id, timeZone: 'America/Lima', expiresAt: expiresAt.toISOString() },
      },
    ]);
  });

  it('BR-07 returns the report in progress instead of starting another', async () => {
    const first = await harness.request('first');
    harness.advance(29.999 * SECOND);
    expect(await harness.request('second')).toEqual(first);
    expect(harness.store.events).toHaveLength(1);
  });

  it('FR-15 starts another when the previous one ran out of time, and leaves that one as failed', async () => {
    const first = await harness.request();
    harness.advance(30 * SECOND);
    const second = await harness.request();
    expect(second.id).not.toBe(first.id);
    expect(harness.stored(first.id)).toMatchObject({
      status: 'failed',
      failureCode: 'REPORT_TIMED_OUT',
      failedAt: first.expiresAt,
    });
  });

  it('FR-16 starts another when the previous one is ready', async () => {
    const first = await harness.request();
    await harness.answer(first);
    expect((await harness.request()).id).not.toBe(first.id);
    expect(harness.stored(first.id).status).toBe('ready');
  });
});

describe('RequestReport after many requests', () => {
  it('limits the reports of the last hour, and says when there will be room again', async () => {
    for (let count = 0; count < REPORTS_PER_HOUR; count += 1) {
      await harness.answer(await harness.request());
      harness.advance(600 * SECOND);
    }
    const rejection = await harness.request().catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(TooManyReportsError);
    // El primero se pidió hace media hora.
    expect(rejection).toMatchObject({ retryAfterSeconds: 1800 });
    expect(harness.store.reports.size).toBe(REPORTS_PER_HOUR);

    harness.advance(1800 * SECOND);
    expect((await harness.request()).status).toBe('in_progress');
  });

  it('BR-07 the limit does not hide the report that is already in progress', async () => {
    for (let count = 1; count < REPORTS_PER_HOUR; count += 1) await harness.answer(await harness.request());
    const last = await harness.request();
    expect(await harness.request()).toEqual(last);
  });
});
