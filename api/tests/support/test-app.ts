import type { FastifyInstance } from 'fastify';
import { inject } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createDatabase, type Database } from '../../src/core/database/database.ts';
import { LogRecorder } from './log-recorder.ts';

interface Options {
  readonly databasePort?: number;
}

/** La aplicación completa sobre el PostgreSQL de las pruebas. */
export class TestApp {
  readonly server: FastifyInstance;
  readonly database: Database;
  readonly logs: LogRecorder;

  private constructor(server: FastifyInstance, database: Database, logs: LogRecorder) {
    this.server = server;
    this.database = database;
    this.logs = logs;
  }

  static async start({ databasePort }: Options = {}): Promise<TestApp> {
    const logs = new LogRecorder();
    const connection = inject('database');
    const database = createDatabase({ ...connection, port: databasePort ?? connection.port }, logs.logger);
    const server = await createApp({ database, logger: logs.logger });
    return new TestApp(server, database, logs);
  }

  async stop(): Promise<void> {
    await this.server.close();
    await this.database.destroy();
  }
}
