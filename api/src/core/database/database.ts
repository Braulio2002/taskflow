import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import type { DatabaseConfig } from '../config/config.ts';
import type { Logger } from '../logging/logger.ts';
import { BorrowedConnection } from './borrowed-connection.ts';

/** Sin tablas a la vista. Cada feature declara las suyas con `$extendTables` y no conoce las de otra. */
export type Database = Kysely<object>;

export function createDatabase(config: DatabaseConfig, logger: Logger): Database {
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password: config.password,
    application_name: 'taskflow-api',
    max: 10,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30_000,
    // Un poco más que el límite del servidor (5 s): cubre el caso en que la red se corta y la respuesta no llega.
    query_timeout: 7000,
  });
  // Una conexión libre también puede caerse. Sin quien escuche este evento, Node termina el proceso.
  // De las que están en uso se ocupa BorrowedConnection.
  pool.on('error', ({ message }) => {
    // El error trae consigo la conexión entera, con la clave que permite cancelar sus consultas: solo va su texto.
    logger.warn({ reason: message }, 'idle database connection failed');
  });
  return new Kysely({
    dialect: new PostgresDialect({
      pool: {
        options: pool.options,
        connect: async () => new BorrowedConnection(await pool.connect()),
        end: async () => pool.end(),
      },
    }),
  });
}

export async function pingDatabase(database: Database): Promise<void> {
  await sql`SELECT 1`.execute(database);
}
