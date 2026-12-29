import type { SecurityEvent } from '../../../../shared/application/security-log.ts';
import type { PasswordHasher } from '../../application/accounts.ports.ts';
import { RegisterUser } from '../../application/register-user.use-case.ts';
import { RenewSession } from '../../application/renew-session.use-case.ts';
import { SessionGranter, type GrantedSession } from '../../application/session-granter.ts';
import { SignIn } from '../../application/sign-in.use-case.ts';
import { SignOut } from '../../application/sign-out.use-case.ts';
import type { Email } from '../../domain/email.ts';
import type { NewPassword } from '../../domain/password.ts';
import type { PersonName } from '../../domain/person-name.ts';
import { InMemoryAccounts } from './in-memory-accounts.ts';

export const marisol = {
  name: 'Marisol Quispe' as PersonName,
  email: 'marisol.quispe@example.com' as Email,
  password: 'luna sobre el Rimac' as NewPassword,
};
export const clientAddress = '203.0.113.7';

/** Un cálculo instantáneo que además cuenta cuántas veces se revisó una contraseña. */
class CountingPasswordHasher implements PasswordHasher {
  checks = 0;

  async hash(password: NewPassword): Promise<string> {
    return Promise.resolve(`hash of ${password}`);
  }

  async matches(password: string, hash: string | undefined): Promise<boolean> {
    this.checks += 1;
    return Promise.resolve(hash === `hash of ${password}`);
  }
}

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Los cuatro casos de uso con todo lo externo en memoria, y un reloj que solo avanza cuando la prueba lo pide. */
export class AccountsHarness {
  readonly store = new InMemoryAccounts();
  readonly passwordHasher = new CountingPasswordHasher();
  readonly events: SecurityEvent[] = [];
  readonly registerUser: RegisterUser;
  readonly signIn: SignIn;
  readonly renewSession: RenewSession;
  readonly signOut: SignOut;
  #now = new Date('2026-12-28T14:00:00.000Z');
  #created = 0;

  constructor() {
    const { store: unitOfWork, passwordHasher, events } = this;
    const clock = { now: () => this.#now };
    const ids = { next: () => this.#next('id') };
    const securityLog = {
      record: (event: SecurityEvent) => {
        events.push(event);
      },
    };
    const refreshTokens = {
      hash: bytesOf,
      create: () => {
        const value = this.#next('refresh-token');
        return { value, hash: bytesOf(value) };
      },
    };
    const attemptKeys = { create: (email: Email, address: string) => bytesOf(`${email} ${address}`) };
    const accessTokens = {
      issue: async () => Promise.resolve({ value: this.#next('access-token'), expiresInSeconds: 900 }),
    };
    const sessionGranter = new SessionGranter(accessTokens, refreshTokens);
    const shared = { unitOfWork, sessionGranter, securityLog, clock };

    this.registerUser = new RegisterUser({ ...shared, passwordHasher, ids });
    this.signIn = new SignIn({ ...shared, passwordHasher, attemptKeys, ids });
    this.renewSession = new RenewSession({ ...shared, refreshTokens });
    this.signOut = new SignOut({ unitOfWork, refreshTokens, securityLog, clock });
  }

  get eventNames(): string[] {
    return this.events.map(({ event }) => event);
  }

  advance(milliseconds: number): void {
    this.#now = new Date(this.#now.getTime() + milliseconds);
  }

  async registerMarisol(): Promise<GrantedSession> {
    return this.registerUser.execute(marisol);
  }

  async signInMarisol(password: string = marisol.password): Promise<GrantedSession> {
    return this.signIn.execute({ email: marisol.email, password, clientAddress });
  }

  #next(prefix: string): string {
    this.#created += 1;
    return `${prefix}-${String(this.#created)}`;
  }
}
