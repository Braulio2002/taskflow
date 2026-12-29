import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';

describe('createLogger', () => {
  it('a database error does not take the data of the row to the log', () => {
    const logs = new LogRecorder();
    const error = Object.assign(new DatabaseError('failed', 6, 'error'), {
      code: '23514',
      constraint: 'tasks_title_check',
      detail: 'Failing row: Llamar a Ana',
    });
    logs.logger.error({ error }, 'request failed');
    expect(logs.lines[0]).toMatchObject({
      error: { type: 'DatabaseError', message: 'failed', code: '23514', constraint: 'tasks_title_check' },
    });
    expect(logs.text).not.toContain('Llamar a Ana');
  });
});
