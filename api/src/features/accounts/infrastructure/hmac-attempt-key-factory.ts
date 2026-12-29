import { createHmac } from 'node:crypto';
import type { AttemptKeyFactory } from '../application/accounts.ports.ts';
import type { Email } from '../domain/email.ts';

/** Un hash sin clave se podría probar con una lista de correos. Con clave, la tabla sola no dice nada. */
export class HmacAttemptKeyFactory implements AttemptKeyFactory {
  readonly #key: Uint8Array;

  constructor(key: Uint8Array) {
    this.#key = key;
  }

  create(email: Email, clientAddress: string): Uint8Array {
    // El salto de línea separa los dos datos: ninguno puede contenerlo, así que no hay dos pares con el mismo texto.
    return createHmac('sha256', this.#key).update(`${email}\n${clientAddress}`).digest();
  }
}
