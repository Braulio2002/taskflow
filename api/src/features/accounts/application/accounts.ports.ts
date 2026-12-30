import type { EventRecorder } from '../../../shared/application/event-recorder.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Email } from '../domain/email.ts';
import type { NewPassword } from '../domain/password.ts';
import type { RefreshToken, Session, SessionId } from '../domain/session.ts';
import type { SignInAttempts } from '../domain/sign-in-attempts.ts';
import type { User } from '../domain/user.ts';

export interface UserRepository {
  /** Falla con `EmailAlreadyRegisteredError` si el correo ya tiene cuenta. */
  add(user: User): Promise<void>;
  findByEmail(email: Email): Promise<User | undefined>;
  findById(id: UserId): Promise<User | undefined>;
}

export interface SessionRepository {
  add(session: Session): Promise<void>;
  addToken(token: RefreshToken): Promise<void>;
  /** Bloquea la sesión hasta que termine la transacción: dos renovaciones a la vez pasan de una en una. */
  lockByTokenHash(hash: Uint8Array): Promise<{ session: Session; token: RefreshToken } | undefined>;
  markTokenAsUsed(token: RefreshToken, now: Date): Promise<void>;
  revoke(id: SessionId, now: Date): Promise<void>;
}

export interface SignInAttemptRepository {
  /** Suma el intento actual y devuelve la cuenta, en un solo paso: cien intentos a la vez se cuentan todos. */
  add(key: Uint8Array, now: Date): Promise<SignInAttempts>;
  clear(key: Uint8Array): Promise<void>;
}

export interface AccountsStores {
  readonly users: UserRepository;
  readonly sessions: SessionRepository;
  readonly signInAttempts: SignInAttemptRepository;
}

/** Todo lo que se hace dentro de `run` se guarda junto o no se guarda. */
export interface AccountsUnitOfWork {
  run<Result>(work: (stores: AccountsStores) => Promise<Result>): Promise<Result>;
}

export interface PasswordHasher {
  hash(password: NewPassword): Promise<string>;
  /** Sin hash (el correo no existe) hace el mismo trabajo y responde `false`: el tiempo no delata qué correos existen. */
  matches(password: string, hash: string | undefined): Promise<boolean>;
}

export interface AccessToken {
  readonly value: string;
  readonly expiresInSeconds: number;
}

export interface AccessTokenIssuer {
  issue(session: Session, now: Date): Promise<AccessToken>;
}

export interface AccessTokenVerifier {
  /** De quién es el token, si lo firmamos nosotros y sigue vivo. */
  verify(token: string, now: Date): Promise<Parsed<UserId, 'TOKEN_EXPIRED' | 'TOKEN_INVALID'>>;
}

export interface RefreshTokenFactory {
  create(): { readonly value: string; readonly hash: Uint8Array };
  hash(value: string): Uint8Array;
}

/** Une el correo y la dirección de quien intenta, sin guardar ninguno de los dos. */
export interface AttemptKeyFactory {
  create(email: Email, clientAddress: string): Uint8Array;
}

/** Lo que se borra de una persona. */
export interface AccountRemoval {
  /** También los eventos que faltan enviar, porque llevan los títulos de sus tareas. */
  deleteEvents(): Promise<void>;
  /** Con la cuenta se van sus sesiones, tareas y reportes. */
  deleteAccount(): Promise<void>;
}

export interface AccountDeletionStores {
  readonly removal: AccountRemoval;
  readonly events: EventRecorder;
}

export interface AccountDeletionUnitOfWork {
  /** Todo o nada, y con la persona bloqueada. Responde `false`, sin hacer nada, si la cuenta no existe. */
  run(userId: UserId, work: (stores: AccountDeletionStores) => Promise<void>): Promise<boolean>;
}

/** Los borrados anotados fuera de la base, para repetirlos si se restaura un respaldo anterior a ellos. */
export interface DeletionJournal {
  /** Al volver, la anotación ya está en el disco. Anotar dos veces la misma cuenta deja una sola línea. */
  add(userId: UserId, deletedAt: Date): Promise<void>;
}
