import { describe, expect, it } from 'vitest';
import { deriveKey } from '../infrastructure/derive-key.ts';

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
