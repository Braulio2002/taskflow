import { Gauge, Registry } from '@prometheus-io/client';
import type { Clock } from '../../shared/application/clock.ts';
import { pingDatabase, poolUsageOf, type Database } from '../database/database.ts';
import type { Logger } from '../logging/logger.ts';
import { LimitedSource } from './limited-source.ts';
import { readOutboxBacklog, type OutboxBacklog } from './outbox-backlog.ts';
import type { DeadLetters, RabbitMqProbe } from './rabbitmq-probe.ts';

const HOUR_MS = 3_600_000;
/** Lo que se espera a PostgreSQL o a RabbitMQ antes de contestar sin sus datos. */
const READ_LIMIT_MS = 2000;

export type RecentReports = Readonly<Record<'ready' | 'failed' | 'in_progress', number>>;

export interface StateMetricsDependencies {
  readonly database: Database;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly countRecentReports: (period: { since: Date; now: Date }) => Promise<RecentReports>;
  readonly rabbitMq: Pick<RabbitMqProbe, 'ping' | 'countDeadLetters'>;
}

/**
 * Lo que se mira en el momento en que se pide. Cada pedido arma su propio registro: una métrica que no se pudo leer no
 * aparece, en lugar de quedar en cero o con un valor viejo.
 */
export class StateMetrics {
  readonly #database: Database;
  readonly #postgresql: LimitedSource<true>;
  readonly #rabbitmq: LimitedSource<true>;
  readonly #outbox: LimitedSource<OutboxBacklog>;
  readonly #reports: LimitedSource<RecentReports>;
  readonly #deadLetters: LimitedSource<DeadLetters>;

  constructor({ database, clock, logger, countRecentReports, rabbitMq }: StateMetricsDependencies) {
    const limits = { logger, limitMs: READ_LIMIT_MS };
    this.#database = database;
    this.#postgresql = new LimitedSource('postgresql', () => pingDatabase(database).then(() => true), limits);
    this.#outbox = new LimitedSource('outbox', () => readOutboxBacklog(database, clock.now()), limits);
    this.#reports = new LimitedSource(
      'reports',
      () => {
        const now = clock.now();
        return countRecentReports({ since: new Date(now.getTime() - HOUR_MS), now });
      },
      limits,
    );
    this.#rabbitmq = new LimitedSource('rabbitmq', () => rabbitMq.ping(), limits);
    this.#deadLetters = new LimitedSource('dead letters', () => rabbitMq.countDeadLetters(), limits);
  }

  async read(): Promise<Registry> {
    const [isPostgresqlUp, isRabbitmqUp, outbox, reports, deadLetters] = await Promise.all([
      this.#postgresql.read(),
      this.#rabbitmq.read(),
      this.#outbox.read(),
      this.#reports.read(),
      this.#deadLetters.read(),
    ]);
    const registry = new Registry();
    addPool(registry, this.#database);
    addGauge(registry, {
      name: 'taskflow_dependency_up',
      help: 'Whether the dependency answers',
      label: 'dependency',
      values: {
        postgresql: Number(isPostgresqlUp ?? false),
        rabbitmq: Number(isRabbitmqUp ?? false),
      },
    });
    if (outbox !== undefined) addOutbox(registry, outbox);
    if (reports !== undefined) {
      const help = 'Reports requested in the last hour; ready means ready before its deadline';
      addGauge(registry, { name: 'taskflow_recent_reports', help: help, label: 'outcome', values: reports });
    }
    if (deadLetters !== undefined) {
      addGauge(registry, {
        name: 'taskflow_dead_letters',
        help: 'Messages waiting in a dead letter queue',
        label: 'queue',
        values: { ...deadLetters },
      });
    }
    return registry;
  }
}

interface LabeledGauge {
  readonly name: string;
  readonly help: string;
  readonly label: string;
  readonly values: Readonly<Record<string, number>>;
}

/** Un valor por cada etiqueta. */
function addGauge(registry: Registry, { name, help, label, values }: LabeledGauge): void {
  const gauge = new Gauge({ name, help, labelNames: [label], registers: [registry] });
  for (const [key, value] of Object.entries(values)) gauge.set({ [label]: key }, value);
}

function addPool(registry: Registry, database: Database): void {
  const { inUse, idle, waiting, max } = poolUsageOf(database);
  // `waiting` no son conexiones abiertas: son los pedidos que esperan una.
  const help = 'Database connections of the pool, and requests waiting for one';
  addGauge(registry, {
    name: 'taskflow_database_connections',
    help: help,
    label: 'state',
    values: { in_use: inUse, idle, waiting },
  });
  new Gauge({
    name: 'taskflow_database_connections_max',
    help: 'Largest size of the database pool',
    registers: [registry],
  }).set(max);
}

function addOutbox(registry: Registry, { pending, oldestSeconds }: OutboxBacklog): void {
  new Gauge({
    name: 'taskflow_outbox_pending_events',
    help: 'Events that RabbitMQ has not confirmed yet',
    registers: [registry],
  }).set(pending);
  new Gauge({
    name: 'taskflow_outbox_oldest_pending_event_seconds',
    help: 'Age of the oldest event still to be sent, 0 if there is none',
    registers: [registry],
  }).set(oldestSeconds);
}
