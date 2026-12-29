import { beforeEach, describe, expect, it } from 'vitest';
import type { Report } from '../domain/report.ts';
import { ReportsHarness, SECOND } from './support/reports-harness.ts';

const tasks = (count: number): { id: string }[] => Array.from({ length: count }, (_, index) => ({ id: String(index) }));

let harness: ReportsHarness;
let report: Report;
beforeEach(async () => {
  harness = new ReportsHarness();
  report = await harness.request();
  harness.advance(SECOND);
});

/** Lo que se envió después del primer pedido. */
const sent = (): { type: string; data: object }[] =>
  harness.store.events.slice(1).map(({ type, data }) => ({ type, data }));

describe('SendSnapshot', () => {
  it('BR-06 sends every task in parts, and then the request again with its new number', async () => {
    harness.store.tasks = tasks(1001);
    expect(await harness.sendSnapshot(report)).toBe(true);
    expect(sent()).toEqual([
      { type: 'snapshot.sent', data: { part: 1, parts: 3, tasks: harness.store.tasks.slice(0, 500) } },
      { type: 'snapshot.sent', data: { part: 2, parts: 3, tasks: harness.store.tasks.slice(500, 1000) } },
      { type: 'snapshot.sent', data: { part: 3, parts: 3, tasks: harness.store.tasks.slice(1000) } },
      {
        type: 'report.requested',
        data: { reportId: report.id, timeZone: 'America/Lima', expiresAt: report.expiresAt.toISOString() },
      },
    ]);
    expect(harness.stored(report.id)).toEqual({ ...report, sequence: 5, snapshotSentAt: harness.now });
  });

  it('BR-06 sends one empty part when there are no tasks, so that the copy is emptied too', async () => {
    await harness.sendSnapshot(report);
    expect(sent()[0]).toEqual({ type: 'snapshot.sent', data: { part: 1, parts: 1, tasks: [] } });
    expect(sent()).toHaveLength(2);
  });

  it('BR-06 does not add an empty part at the end when the last one is full', async () => {
    harness.store.tasks = tasks(500);
    await harness.sendSnapshot(report);
    expect(sent()).toHaveLength(2);
    expect(sent()[0]).toMatchObject({ data: { part: 1, parts: 1 } });
  });
});

describe('SendSnapshot when there is nothing more to send', () => {
  it('a repeated notice does not send the copy twice', async () => {
    await harness.sendSnapshot(report);
    const { events } = harness.store;
    const count = events.length;
    expect(await harness.sendSnapshot(report)).toBe(false);
    expect(harness.store.events).toHaveLength(count);
    expect(harness.stored(report.id).status).toBe('in_progress');
  });

  it('BR-06 the report fails if the copy is still incomplete after sending it', async () => {
    await harness.sendSnapshot(report);
    const count = harness.store.events.length;
    expect(await harness.sendSnapshot(harness.stored(report.id))).toBe(true);
    expect(harness.stored(report.id)).toMatchObject({
      status: 'failed',
      failureCode: 'COPY_INCOMPLETE',
      failedAt: harness.now,
    });
    expect(harness.store.events).toHaveLength(count);
  });

  it('sends nothing for a report that ran out of time: nobody is waiting for it', async () => {
    harness.advance(60 * SECOND);
    expect(await harness.sendSnapshot(report)).toBe(false);
    expect(sent()).toEqual([]);
  });

  it('sends nothing for a report that is gone', async () => {
    harness.store.reports.clear();
    expect(await harness.sendSnapshot(report)).toBe(false);
    expect(sent()).toEqual([]);
  });
});
