import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { PasswordHasher } from '../application/accounts.ports.ts';
import type { NewPassword } from '../domain/password.ts';

/**
 * El mínimo que recomienda OWASP para Argon2id, que es el algoritmo por defecto de la librería.
 * Cada cálculo ocupa 19 MiB y corre en los cuatro hilos auxiliares de Node: como máximo hay cuatro a la vez.
 */
const COST = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export class Argon2PasswordHasher implements PasswordHasher {
  readonly #decoyHash: string;

  private constructor(decoyHash: string) {
    this.#decoyHash = decoyHash;
  }

  static async create(): Promise<Argon2PasswordHasher> {
    return new Argon2PasswordHasher(await hash(randomBytes(32), COST));
  }

  hash(password: NewPassword): Promise<string> {
    return hash(password, COST);
  }

  async matches(password: string, passwordHash: string | undefined): Promise<boolean> {
    const isMatch = await verify(passwordHash ?? this.#decoyHash, password);
    return passwordHash !== undefined && isMatch;
  }
}
