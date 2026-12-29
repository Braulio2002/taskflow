import type { Kysely } from 'kysely';

type Bytes = Uint8Array;

/** Las tablas y columnas que usa esta feature. Ninguna otra las ve. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Kysely no acepta una interface aquí
export type AccountsTables = {
  users: {
    id: string;
    name: string;
    email: string;
    password_hash: string;
    created_at: Date;
    updated_at: Date;
  };
  sessions: {
    id: string;
    user_id: string;
    created_at: Date;
    expires_at: Date;
    revoked_at: Date | null;
  };
  refresh_tokens: {
    token_hash: Bytes;
    session_id: string;
    created_at: Date;
    used_at: Date | null;
  };
  sign_in_attempts: {
    attempt_key: Bytes;
    failures: number;
    window_started_at: Date;
  };
};

/** Sirve para la base y para una transacción: en Kysely, una transacción también es una base. */
export type AccountsDatabase = Kysely<AccountsTables>;
