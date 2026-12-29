import { createApp } from './app.ts';
import { createBackgroundWork } from './background.ts';
import { loadConfig } from './core/config/config.ts';
import { createDatabase } from './core/database/database.ts';
import { createLogger } from './core/logging/logger.ts';
import { systemClock } from './core/time/system-clock.ts';

/** Fijo: es el mismo que esperan el Dockerfile, la prueba de salud de Compose y Nginx. */
const HTTP_PORT = 3000;

const config = loadConfig(process.env);
const logger = createLogger(config.logLevel);
const database = createDatabase(config.database, logger);
const dependencies = { config, database, logger, clock: systemClock };
const server = await createApp(dependencies);
const background = createBackgroundWork(dependencies);

/** Deja de aceptar peticiones, termina lo que está en curso y recién entonces cierra la base. */
async function stop(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, 'stopping');
  await server.close();
  await background.stop();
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

background.start();
await server.listen({ host: '0.0.0.0', port: HTTP_PORT });
