import type { Config } from './core/config/config.ts';
import type { Database } from './core/database/database.ts';
import { UuidV7Generator } from './core/ids/uuid-v7-generator.ts';
import type { Logger } from './core/logging/logger.ts';
import { RabbitMqConsumer } from './core/messaging/rabbitmq-consumer.ts';
import { rabbitMqPublisher } from './core/messaging/rabbitmq-publisher.ts';
import { OutboxPublisher } from './core/outbox/outbox-publisher.ts';
import { createWorkerMessagesHandler } from './features/reports/index.ts';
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

/** Lo que hace la API sin que nadie se lo pida: enviar los eventos y recibir las respuestas. */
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
