import { createHash, randomBytes } from 'node:crypto';
import type { RefreshTokenFactory } from '../application/accounts.ports.ts';

export class RandomRefreshTokenFactory implements RefreshTokenFactory {
  create(): { value: string; hash: Uint8Array } {
    const value = randomBytes(32).toString('base64url');
    return { value, hash: this.hash(value) };
  }

  /** SHA-256 alcanza: el token son 256 bits al azar y no se puede adivinar, a diferencia de una contraseña. */
  hash(value: string): Uint8Array {
    return createHash('sha256').update(value).digest();
  }
}
