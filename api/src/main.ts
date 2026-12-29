import { createApp } from './app.ts';
import { loadConfig } from './core/config/config.ts';
import { createDatabase } from './core/database/database.ts';
import { createLogger } from './core/logging/logger.ts';
import { systemClock } from './core/time/system-clock.ts';

const config = loadConfig(process.env);
const logger = createLogger(config.logLevel);
const database = createDatabase(config.database, logger);
const server = await createApp({ config, database, logger, clock: systemClock });

/** Deja de aceptar peticiones, termina las que están en curso y recién entonces cierra la base. */
async function stop(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, 'stopping');
  await server.close();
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

await server.listen({ host: '0.0.0.0', port: config.httpPort });
