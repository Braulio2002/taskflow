import type {
  AccountsStores,
  AccountsUnitOfWork,
  SessionRepository,
  SignInAttemptRepository,
  UserRepository,
} from '../../application/accounts.ports.ts';
import { EmailAlreadyRegisteredError } from '../../domain/accounts.errors.ts';
import type { RefreshToken, Session } from '../../domain/session.ts';
import { ATTEMPTS_WINDOW_MS, type SignInAttempts } from '../../domain/sign-in-attempts.ts';
import type { User } from '../../domain/user.ts';

const keyOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

/** Las tablas de cuentas en memoria, con las mismas reglas que la base: correo único y todo o nada. */
export class InMemoryAccounts implements AccountsUnitOfWork {
  users = new Map<string, User>();
  sessions = new Map<string, Session>();
  tokens = new Map<string, RefreshToken>();
  attempts = new Map<string, SignInAttempts>();

  async run<Result>(work: (stores: AccountsStores) => Promise<Result>): Promise<Result> {
    const users = new Map(this.users);
    const sessions = new Map(this.sessions);
    const tokens = new Map(this.tokens);
    const attempts = new Map(this.attempts);
    try {
      return await work({
        users: this.#userRepository(),
        sessions: this.#sessionRepository(),
        signInAttempts: this.#attemptRepository(),
      });
    } catch (error) {
      Object.assign(this, { users, sessions, tokens, attempts });
      throw error;
    }
  }

  #userRepository(): UserRepository {
    const findByEmail: UserRepository['findByEmail'] = async (email) =>
      Promise.resolve([...this.users.values()].find((user) => user.email === email));
    return {
      findByEmail,
      findById: async (id) => Promise.resolve(this.users.get(id)),
      add: async (user) => {
        if (await findByEmail(user.email)) throw new EmailAlreadyRegisteredError();
        this.users.set(user.id, user);
      },
    };
  }

  #sessionRepository(): SessionRepository {
    return {
      add: async (session) => {
        await Promise.resolve(this.sessions.set(session.id, session));
      },
      addToken: async (token) => {
        await Promise.resolve(this.tokens.set(keyOf(token.hash), token));
      },
      lockByTokenHash: async (hash) => {
        const token = this.tokens.get(keyOf(hash));
        const session = token && this.sessions.get(token.sessionId);
        return Promise.resolve(session && { session, token });
      },
      markTokenAsUsed: async (token, usedAt) => {
        await Promise.resolve(this.tokens.set(keyOf(token.hash), { ...token, usedAt }));
      },
      revoke: async (id, revokedAt) => {
        const session = this.sessions.get(id);
        if (session) await Promise.resolve(this.sessions.set(id, { ...session, revokedAt }));
      },
    };
  }

  #attemptRepository(): SignInAttemptRepository {
    return {
      add: async (key, now) => {
        const previous = this.attempts.get(keyOf(key));
        const isSameWindow = previous && now.getTime() - previous.windowStartedAt.getTime() < ATTEMPTS_WINDOW_MS;
        const attempts = isSameWindow ? { ...previous, count: previous.count + 1 } : { count: 1, windowStartedAt: now };
        this.attempts.set(keyOf(key), attempts);
        return Promise.resolve(attempts);
      },
      clear: async (key) => {
        await Promise.resolve(this.attempts.delete(keyOf(key)));
      },
    };
  }
}
