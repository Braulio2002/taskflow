import { verify } from '@node-rs/argon2';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewPassword } from '../domain/password.ts';
import { Argon2PasswordHasher } from '../infrastructure/argon2-password-hasher.ts';

// La librería real, con un registro de sus llamadas.
vi.mock('@node-rs/argon2', { spy: true });

const PASSWORD = 'luna sobre el Rimac' as NewPassword;
const OWASP_MINIMUM = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/;

describe('Argon2PasswordHasher', () => {
  let hasher: Argon2PasswordHasher;
  beforeEach(async () => {
    hasher = await Argon2PasswordHasher.create();
    vi.mocked(verify).mockClear();
  });

  it('FR-02 recognizes only the right password', async () => {
    const hash = await hasher.hash(PASSWORD);
    expect(hash).toMatch(OWASP_MINIMUM);
    expect(await hasher.matches(PASSWORD, hash)).toBe(true);
    expect(await hasher.matches('another password', hash)).toBe(false);
  });

  it('FR-02 does the same work when the email has no account, so the time does not give it away', async () => {
    expect(await hasher.matches(PASSWORD, undefined)).toBe(false);
    expect(verify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(OWASP_MINIMUM), PASSWORD);
  });
});
