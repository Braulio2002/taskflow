import fc from 'fast-check';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { isDatabaseUnavailable, isUniqueViolation } from '../database/database-errors.ts';
import { UuidV7Generator } from '../ids/uuid-v7-generator.ts';
import { deriveKey } from '../security/derive-key.ts';
import { systemClock } from '../time/system-clock.ts';

function databaseError(code: string, constraint?: string): DatabaseError {
  return Object.assign(new DatabaseError('failed', 6, 'error'), { code, constraint });
}

describe('deriveKey', () => {
  const masterKey = new Uint8Array(64).fill(7);

  it('gives the same key for the same purpose and a different one for another', () => {
    expect(deriveKey(masterKey, 'access-token')).toEqual(deriveKey(masterKey, 'access-token'));
    expect(deriveKey(masterKey, 'access-token')).not.toEqual(deriveKey(masterKey, 'sign-in-attempts'));
  });

  it('gives 256 bits, the minimum that HS256 accepts', () => {
    expect(deriveKey(masterKey, 'access-token')).toHaveLength(32);
  });
});

describe('UuidV7Generator', () => {
  const at = (milliseconds: number): string => new UuidV7Generator({ now: () => new Date(milliseconds) }).next();
  const anyTime = fc.integer({ min: 0, max: 2 ** 48 - 1 });

  it('writes a valid version 7 identifier that starts with the time', () => {
    fc.assert(
      fc.property(anyTime, (milliseconds) => {
        const id = at(milliseconds);
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(milliseconds);
      }),
    );
  });

  it('sorts by the moment it was created', () => {
    fc.assert(
      fc.property(anyTime, anyTime, (one, other) => {
        fc.pre(one !== other);
        expect(at(one) < at(other)).toBe(one < other);
      }),
    );
  });

  it('never repeats, even in the same millisecond', () => {
    const ids = Array.from({ length: 1000 }, () => at(1_767_000_000_000));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('systemClock', () => {
  it('tells the current time', () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('createLogger', () => {
  it('a database error does not take the data of the row to the log', () => {
    const logs = new LogRecorder();
    const error = Object.assign(databaseError('23514', 'tasks_title_check'), { detail: 'Failing row: Llamar a Ana' });
    logs.logger.error({ error }, 'request failed');
    expect(logs.lines[0]).toMatchObject({
      error: { type: 'DatabaseError', message: 'failed', code: '23514', constraint: 'tasks_title_check' },
    });
    expect(logs.text).not.toContain('Llamar a Ana');
  });
});

describe('database errors', () => {
  it('recognizes only the repeated value it was asked about', () => {
    expect(isUniqueViolation(databaseError('23505', 'users_email_key'), 'users_email_key')).toBe(true);
    expect(isUniqueViolation(databaseError('23505', 'users_pkey'), 'users_email_key')).toBe(false);
    expect(isUniqueViolation(databaseError('23503', 'users_email_key'), 'users_email_key')).toBe(false);
    expect(isUniqueViolation(new Error('23505'), 'users_email_key')).toBe(false);
  });

  it.each([
    ['a refused connection', Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })],
    ['a server that is shutting down', databaseError('57P01')],
    ['too many connections', databaseError('53300')],
    ['a query that took too long', databaseError('57014')],
    ['a lock that took too long', databaseError('55P03')],
    ['a query without an answer', new Error('Query read timeout')],
    ['a full pool', new Error('timeout exceeded when trying to connect')],
    ['a connection cut halfway', new Error('Connection terminated unexpectedly')],
  ])('says the database is unavailable after %s', (_case, error) => {
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it.each([
    ['a repeated value', databaseError('23505')],
    ['a wrong query', databaseError('42601')],
    ['a bug of ours', new TypeError('x is not a function')],
    ['something that is not an error', 'ECONNREFUSED'],
  ])('does not blame the database for %s', (_case, error) => {
    expect(isDatabaseUnavailable(error)).toBe(false);
  });
});
