import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { DailyCleanup } from '../maintenance/daily-cleanup.ts';

const DAY_MS = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-29T14:00:00.000Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('DailyCleanup', () => {
  it('cleans when it starts and every 24 hours, each thing with its own age', async () => {
    const limits: Record<string, string[]> = { reports: [], keys: [] };
    const retention = (name: string, days: number) => ({
      name,
      days,
      deleteBefore: async (limit: Date) => {
        limits[name]?.push(limit.toISOString());
        return Promise.resolve(3);
      },
    });
    const logs = new LogRecorder();
    const cleanup = new DailyCleanup({
      retentions: [retention('reports', 30), retention('keys', 1)],
      clock: { now: () => new Date() },
      logger: logs.logger,
    });
    cleanup.start();
    cleanup.start();
    await vi.advanceTimersByTimeAsync(DAY_MS);
    await cleanup.stop();
    await vi.advanceTimersByTimeAsync(DAY_MS);

    expect(limits).toEqual({
      reports: ['2026-11-29T14:00:00.000Z', '2026-11-30T14:00:00.000Z'],
      keys: ['2026-12-28T14:00:00.000Z', '2026-12-29T14:00:00.000Z'],
    });
    expect(logs.lines).toHaveLength(4);
  });
});

describe('DailyCleanup when it stops or something fails', () => {
  it('stops between two things to clean, without waiting for all of them', async () => {
    const cleaned: string[] = [];
    const { promise: isCleaning, resolve: startedCleaning } = Promise.withResolvers<undefined>();
    const { promise: work, resolve: finishWork } = Promise.withResolvers<number>();
    const cleanup = new DailyCleanup({
      retentions: ['reports', 'keys'].map((name) => ({
        name,
        days: 1,
        deleteBefore: async (_limit: Date, stopping: AbortSignal) => {
          cleaned.push(`${name} ${String(stopping.aborted)}`);
          startedCleaning(undefined);
          const deleted = await work;
          cleaned.push(`${name} ${String(stopping.aborted)}`);
          return deleted;
        },
      })),
      clock: { now: () => new Date() },
      logger: new LogRecorder().logger,
    });
    cleanup.start();
    await isCleaning;
    const stopped = cleanup.stop();
    finishWork(0);
    await stopped;
    expect(cleaned).toEqual(['reports false', 'reports true']);
  });

  it('a failure is reported and does not prevent cleaning the rest', async () => {
    const logs = new LogRecorder();
    const cleanup = new DailyCleanup({
      retentions: [
        { name: 'reports', days: 30, deleteBefore: async () => Promise.reject(new Error('no connection')) },
        { name: 'keys', days: 1, deleteBefore: async () => Promise.resolve(0) },
        { name: 'sessions', days: 7, deleteBefore: async () => Promise.resolve(2) },
      ],
      clock: { now: () => new Date() },
      logger: logs.logger,
    });
    cleanup.start();
    await vi.advanceTimersByTimeAsync(0);
    await cleanup.stop();
    expect(logs.lines).toEqual([
      expect.objectContaining({ level: 'error', retention: 'reports', reason: 'no connection' }),
      expect.objectContaining({ level: 'info', retention: 'sessions', days: 7, deleted: 2 }),
    ]);
  });
});
