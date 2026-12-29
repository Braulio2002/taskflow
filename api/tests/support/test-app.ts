import type { FastifyInstance } from 'fastify';
import { inject } from 'vitest';
import { createApp } from '../../src/app.ts';
import { createDatabase, type Database } from '../../src/core/database/database.ts';
import { LogRecorder } from './log-recorder.ts';

export const PUBLIC_ORIGIN = 'http://localhost:8080';
export const MASTER_KEY = new Uint8Array(64).fill(42);

interface Options {
  readonly publicOrigin?: string;
  readonly databasePort?: number;
}

/** La aplicación completa sobre el PostgreSQL de las pruebas, con un reloj que solo avanza cuando se le pide. */
export class TestApp {
  readonly server: FastifyInstance;
  readonly database: Database;
  readonly logs: LogRecorder;
  readonly #clock: { current: Date };

  private constructor(server: FastifyInstance, database: Database, logs: LogRecorder, clock: { current: Date }) {
    this.server = server;
    this.database = database;
    this.logs = logs;
    this.#clock = clock;
  }

  static async start({ publicOrigin = PUBLIC_ORIGIN, databasePort }: Options = {}): Promise<TestApp> {
    const logs = new LogRecorder();
    const connection = inject('database');
    const database = createDatabase({ ...connection, port: databasePort ?? connection.port }, logs.logger);
    const clock = { current: new Date('2026-12-28T14:00:00.000Z') };
    const server = await createApp({
      config: { publicOrigin, masterKey: MASTER_KEY },
      database,
      logger: logs.logger,
      clock: { now: () => clock.current },
    });
    return new TestApp(server, database, logs, clock);
  }

  get now(): Date {
    return this.#clock.current;
  }

  advance(milliseconds: number): void {
    this.#clock.current = new Date(this.#clock.current.getTime() + milliseconds);
  }

  async stop(): Promise<void> {
    await this.server.close();
    await this.database.destroy();
  }
}
