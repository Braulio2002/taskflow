import { describe, expect, it } from 'vitest';
import { failureReason } from '../logging/failure-reason.ts';

describe('failureReason', () => {
  it.each([
    ['its message', new Error('broken'), 'broken'],
    ['its code too', Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }), 'ECONNREFUSED: connect'],
    ['only the code, if there is no message', Object.assign(new AggregateError([]), { code: 'X' }), 'X'],
    ['its name, if there is nothing else', new TypeError(''), 'TypeError'],
    ['the value, if it is not an error', 'broken', 'broken'],
  ])('tells %s', (_case, error, reason) => {
    expect(failureReason(error)).toBe(reason);
  });
});
