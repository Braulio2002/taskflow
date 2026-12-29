import { hkdfSync } from 'node:crypto';

export type KeyPurpose = 'access-token' | 'sign-in-attempts';

/** Una clave distinta para cada uso, a partir de una sola: si se filtra una, la otra sigue sirviendo. */
export function deriveKey(masterKey: Uint8Array, purpose: KeyPurpose): Uint8Array {
  return new Uint8Array(hkdfSync('sha256', masterKey, '', `taskflow/${purpose}`, 32));
}
