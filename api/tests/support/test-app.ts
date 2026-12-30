import type { FastifyInstance } from 'fastify';
import { inject } from 'vitest';
import { createApp } from '../../src/app.ts';
import type { DatabaseConfig, RabbitMqConfig } from '../../src/core/config/config.ts';
import { createDatabase, type Database } from '../../src/core/database/database.ts';
import type { Clock } from '../../src/shared/application/clock.ts';
import { LogRecorder } from './log-recorder.ts';

export const PUBLIC_ORIGIN = 'http://localhost:8080';
/** Pocas, para llegar al límite enseguida, y más de las que usa cualquier otra prueba. */
export const REQUESTS_PER_MINUTE = 60;
export const REPORTS_PER_HOUR = 3;
/** Más de las que crea cualquier otra prueba con peticiones. */
export const TASKS_PER_PERSON = 100;
export const MASTER_KEY = new Uint8Array(64).fill(42);

interface Options {
  readonly publicOrigin?: string;
  /** Otro camino hacia la misma base, para poder cortarlo. */
  readonly databaseAddress?: Pick<DatabaseConfig, 'host' | 'port'>;
  readonly reportsDirectory?: string;
  /** Otro camino o usuario de RabbitMQ. La aplicación solo se conecta si le piden las métricas. */
  readonly rabbitMq?: Partial<RabbitMqConfig>;
}

class ManualClock implements Clock {
  #current = new Date('2026-12-28T14:00:00.000Z');

  now(): Date {
    return this.#current;
  }

  advance(milliseconds: number): void {
    this.#current = new Date(this.#current.getTime() + milliseconds);
  }
}

/** La aplicación completa sobre el PostgreSQL de las pruebas, con un reloj que solo avanza cuando se le pide. */
export class TestApp {
  readonly server: FastifyInstance;
  readonly database: Database;
  readonly logs: LogRecorder;
  readonly clock: ManualClock;

  private constructor(server: FastifyInstance, database: Database, logs: LogRecorder, clock: ManualClock) {
    this.server = server;
    this.database = database;
    this.logs = logs;
    this.clock = clock;
  }

  static async start(options: Options = {}): Promise<TestApp> {
    const { publicOrigin = PUBLIC_ORIGIN, databaseAddress, rabbitMq } = options;
    const { reportsDirectory = 'missing-folder' } = options;
    const logs = new LogRecorder();
    const database = createDatabase({ ...inject('database'), ...databaseAddress }, logs.logger);
    const clock = new ManualClock();
    const server = await createApp({
      config: {
        publicOrigin,
        masterKey: MASTER_KEY,
        requestsPerMinute: REQUESTS_PER_MINUTE,
        tasksPerPerson: TASKS_PER_PERSON,
        reportsPerHour: REPORTS_PER_HOUR,
        reportsDirectory,
        rabbitMq: { ...inject('rabbitMq').api, ...rabbitMq },
      },
      database,
      logger: logs.logger,
      clock,
    });
    return new TestApp(server, database, logs, clock);
  }

  get now(): Date {
    return this.clock.now();
  }

  advance(milliseconds: number): void {
    this.clock.advance(milliseconds);
  }

  async stop(): Promise<void> {
    await this.server.close();
    await this.database.destroy();
  }
}
