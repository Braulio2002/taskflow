import { expect, test } from 'vitest';
import { toErrorCode } from '../services/error-code.ts';

test('the screen shows only the start of the id', () => {
  expect(toErrorCode('7f3a91c2-0d4e-4b6a-8c1f-5e2d3a4b5c6d')).toBe('7F3A-91C2');
});
