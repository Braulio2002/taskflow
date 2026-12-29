import type { Config } from './core/config/config.ts';
import type { Database } from './core/database/database.ts';
import { UuidV7Generator } from './core/ids/uuid-v7-generator.ts';
import type { Logger } from './core/logging/logger.ts';
import { DailyCleanup, type Retention } from './core/maintenance/daily-cleanup.ts';
import { RabbitMqConsumer } from './core/messaging/rabbitmq-consumer.ts';
import { rabbitMqPublisher } from './core/messaging/rabbitmq-publisher.ts';
import { deletePublishedEventsBefore } from './core/outbox/outbox-cleanup.ts';
import { OutboxPublisher } from './core/outbox/outbox-publisher.ts';
import { deleteSessionsEndedBefore, deleteSignInAttemptsBefore } from './features/accounts/index.ts';
import { createWorkerMessagesHandler, deleteReportsBefore } from './features/reports/index.ts';
import { deleteIdempotencyKeysBefore } from './features/tasks/index.ts';
import type { Clock } from './shared/application/clock.ts';

interface Dependencies {
  readonly config: Pick<Config, 'rabbitMq'>;
  readonly database: Database;
  readonly logger: Logger;
  readonly clock: Clock;
}

export interface BackgroundWork {
  start(): void;
  /** Termina lo que tiene en la mano. */
  stop(): Promise<void>;
}

/** Lo que guarda la API y cuánto dura. Los reportes y los eventos duran igual: con ellos se sabe qué cambió después. */
function retentionsOf(database: Database): Retention[] {
  return [
    { name: 'reports', days: 30, delete: deleteReportsBefore },
    { name: 'published events', days: 30, delete: deletePublishedEventsBefore },
    { name: 'ended sessions', days: 7, delete: deleteSessionsEndedBefore },
    { name: 'sign-in attempts', days: 1, delete: deleteSignInAttemptsBefore },
    { name: 'idempotency keys', days: 1, delete: deleteIdempotencyKeysBefore },
  ].map(({ delete: deleteOld, ...retention }) => ({
    ...retention,
    deleteBefore: (limit: Date, stopping: AbortSignal) => deleteOld({ database, stopping }, limit),
  }));
}

/** Lo que hace la API sin que nadie se lo pida: enviar los eventos, recibir las respuestas y borrar lo viejo. */
export function createBackgroundWork({ config, database, logger, clock }: Dependencies): BackgroundWork {
  const { rabbitMq } = config;
  const ids = new UuidV7Generator(clock);
  const work: readonly BackgroundWork[] = [
    new OutboxPublisher({ database, openChannel: rabbitMqPublisher(rabbitMq, 'taskflow.events'), clock, logger }),
    new RabbitMqConsumer({
      config: rabbitMq,
      queue: 'api.results',
      handler: createWorkerMessagesHandler({ database, clock, ids, logger }),
      logger,
    }),
    new DailyCleanup({ retentions: retentionsOf(database), clock, logger }),
  ];
  return {
    start: () => {
      for (const part of work) part.start();
    },
    stop: async () => {
      await Promise.all(work.map(async (part) => part.stop()));
    },
  };
}
