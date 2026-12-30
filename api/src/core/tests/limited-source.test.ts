import { describe, expect, it } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { LimitedSource } from '../metrics/limited-source.ts';

function sourceOf(read: () => Promise<number>, logs = new LogRecorder()): LimitedSource<number> {
  return new LimitedSource('outbox', read, { logger: logs.logger, limitMs: 20 });
}

describe('a source of metrics', () => {
  it('gives what it read', async () => {
    await expect(sourceOf(() => Promise.resolve(7)).read()).resolves.toBe(7);
  });

  it('gives nothing when it does not answer in time, and does not ask it again meanwhile', async () => {
    let calls = 0;
    const source = sourceOf(() => {
      calls += 1;
      return new Promise<number>(() => undefined);
    });

    await expect(source.read()).resolves.toBeUndefined();
    await expect(source.read()).resolves.toBeUndefined();

    expect(calls).toBe(1);
  });

  it('warns once during an outage, and says when it is over', async () => {
    const logs = new LogRecorder();
    let isDown = true;
    const source = sourceOf(() => (isDown ? Promise.reject(new Error('it is down')) : Promise.resolve(1)), logs);

    await source.read();
    await source.read();
    isDown = false;
    await expect(source.read()).resolves.toBe(1);

    expect(logs.lines.map(({ level, message }) => [level, message])).toEqual([
      ['warn', 'metrics are missing: cannot read'],
      ['debug', 'metrics are missing: cannot read'],
      ['info', 'metrics can be read again'],
    ]);
  });
});
