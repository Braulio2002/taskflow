import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { isDatabaseUnavailable, isUniqueViolation } from '../database/database-errors.ts';

function databaseError(code: string, constraint?: string): DatabaseError {
  return Object.assign(new DatabaseError('failed', 6, 'error'), { code, constraint });
}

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
