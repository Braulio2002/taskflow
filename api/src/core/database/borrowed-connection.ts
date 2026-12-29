import type { PostgresCursor, PostgresPoolClient, PostgresQueryResult } from 'kysely';
import type { PoolClient } from 'pg';
import { isUnanswered } from './database-errors.ts';

/**
 * Una conexión mientras alguien la usa. Si se rompe, no vuelve al grupo de las disponibles.
 *
 * node-postgres deja dos casos a cargo de quien la pide. Si el servidor la cierra entre dos consultas de una
 * transacción, avisa con un evento, y sin quien lo escuche Node termina el proceso. Si una consulta se queda sin
 * respuesta, la conexión la sigue esperando, y lo que se le pida después esperaría detrás.
 */
export class BorrowedConnection implements PostgresPoolClient {
  readonly #client: PoolClient;
  readonly #rememberFailure = (failure: Error): void => {
    this.#failure ??= failure;
  };
  #failure: Error | undefined;

  constructor(client: PoolClient) {
    this.#client = client;
    client.on('error', this.#rememberFailure);
  }

  query<Row>(sql: string, parameters: readonly unknown[]): Promise<PostgresQueryResult<Row>>;
  query<Row>(cursor: PostgresCursor<Row>): PostgresCursor<Row>;
  query<Row>(
    query: string | PostgresCursor<Row>,
    parameters: readonly unknown[] = [],
  ): Promise<PostgresQueryResult<Row>> | PostgresCursor<Row> {
    const client: PostgresPoolClient = this.#client;
    if (typeof query !== 'string') return client.query(query);
    return this.#run(() => client.query<Row>(query, parameters));
  }

  release(isDiscarded = false): void {
    this.#client.off('error', this.#rememberFailure);
    this.#client.release(isDiscarded || this.#failure !== undefined);
  }

  /** Después de una rotura todo falla al instante con la causa original, también el ROLLBACK. */
  async #run<Result>(send: () => Promise<Result>): Promise<Result> {
    if (this.#failure) throw this.#failure;
    try {
      return await send();
    } catch (error) {
      if (isUnanswered(error)) this.#rememberFailure(error);
      throw error;
    }
  }
}
