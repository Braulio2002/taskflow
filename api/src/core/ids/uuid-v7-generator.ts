import { randomBytes } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';

/**
 * UUID versión 7 (RFC 9562): los primeros 48 bits son la hora y el resto es azar.
 * El de Node, `crypto.randomUUIDv7`, no deja elegir la hora, y aquí sale del mismo reloj que todo lo demás.
 */
export class UuidV7Generator implements IdGenerator {
  readonly #clock: Clock;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  next(): string {
    const bytes = randomBytes(16);
    bytes.writeUIntBE(this.#clock.now().getTime(), 0, 6);
    bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x70, 6);
    bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
    return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  }
}
