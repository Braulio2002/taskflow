import type { SessionRepository } from '../application/accounts.ports.ts';
import type { RefreshToken, Session, SessionId } from '../domain/session.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { AccountsDatabase } from './accounts.tables.ts';

export class KyselySessionRepository implements SessionRepository {
  readonly #database: AccountsDatabase;

  constructor(database: AccountsDatabase) {
    this.#database = database;
  }

  async add(session: Session): Promise<void> {
    await this.#database
      .insertInto('sessions')
      .values({
        id: session.id,
        user_id: session.userId,
        created_at: session.createdAt,
        expires_at: session.expiresAt,
        revoked_at: session.revokedAt,
      })
      .execute();
  }

  async addToken(token: RefreshToken): Promise<void> {
    await this.#database
      .insertInto('refresh_tokens')
      .values({
        token_hash: token.hash,
        session_id: token.sessionId,
        created_at: token.createdAt,
        used_at: token.usedAt,
      })
      .execute();
  }

  async lockByTokenHash(hash: Uint8Array): Promise<{ session: Session; token: RefreshToken } | undefined> {
    const row = await this.#database
      .selectFrom('refresh_tokens')
      .innerJoin('sessions', 'sessions.id', 'refresh_tokens.session_id')
      .select([
        'refresh_tokens.token_hash',
        'refresh_tokens.created_at as token_created_at',
        'refresh_tokens.used_at',
        'sessions.id',
        'sessions.user_id',
        'sessions.created_at',
        'sessions.expires_at',
        'sessions.revoked_at',
      ])
      .where('refresh_tokens.token_hash', '=', hash)
      // Las dos filas: con solo la sesión, quien esperaba leería la fecha de uso anterior a la espera.
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return undefined;

    const id = row.id as SessionId;
    return {
      session: {
        id,
        userId: row.user_id as UserId,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
      },
      token: { hash: row.token_hash, sessionId: id, createdAt: row.token_created_at, usedAt: row.used_at },
    };
  }

  async markTokenAsUsed(token: RefreshToken, now: Date): Promise<void> {
    await this.#database
      .updateTable('refresh_tokens')
      .set({ used_at: now })
      .where('token_hash', '=', token.hash)
      .execute();
  }

  async revoke(id: SessionId, now: Date): Promise<void> {
    await this.#database.updateTable('sessions').set({ revoked_at: now }).where('id', '=', id).execute();
  }
}
