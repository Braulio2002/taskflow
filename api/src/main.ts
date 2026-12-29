import { createApp } from './app.ts';
import { loadConfig } from './core/config/config.ts';
import { createDatabase } from './core/database/database.ts';
import { createLogger } from './core/logging/logger.ts';
import { rabbitMqPublisher } from './core/messaging/rabbitmq-publisher.ts';
import { OutboxPublisher } from './core/outbox/outbox-publisher.ts';
import { systemClock } from './core/time/system-clock.ts';

const config = loadConfig(process.env);
const logger = createLogger(config.logLevel);
const database = createDatabase(config.database, logger);
const server = await createApp({ config, database, logger, clock: systemClock });
const openChannel = rabbitMqPublisher(config.rabbitMq, 'taskflow.events');
const publisher = new OutboxPublisher({ database, openChannel, clock: systemClock, logger });

/** Deja de aceptar peticiones, termina lo que está en curso y recién entonces cierra la base. */
async function stop(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, 'stopping');
  await server.close();
  await publisher.stop();
  await database.destroy();
  logger.info('stopped');
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    stop(signal).catch((error: unknown) => {
      logger.error({ error }, 'could not stop cleanly');
      process.exitCode = 1;
    });
  });
}

publisher.start();
await server.listen({ host: '0.0.0.0', port: config.httpPort });
