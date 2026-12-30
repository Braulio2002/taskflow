import type { FastifyInstance } from 'fastify';
import type { Config } from './core/config/config.ts';
import { pingDatabase, type Database } from './core/database/database.ts';
import { healthRoutes } from './core/http/health.routes.ts';
import { createHttpServer } from './core/http/http-server.ts';
import { registerPrivateArea } from './core/http/private-area.ts';
import { UuidV7Generator } from './core/ids/uuid-v7-generator.ts';
import { LoggedSecurityEvents, type Logger } from './core/logging/logger.ts';
import { registerMetrics } from './core/metrics/metrics.routes.ts';
import { accountsProblems, registerAccounts } from './features/accounts/index.ts';
import { countRecentReports, registerReports, reportsProblems } from './features/reports/index.ts';
import { registerTasks, tasksProblems } from './features/tasks/index.ts';
import type { Clock } from './shared/application/clock.ts';

export interface AppDependencies {
  readonly config: Pick<
    Config,
    | 'publicOrigin'
    | 'masterKey'
    | 'requestsPerMinute'
    | 'tasksPerPerson'
    | 'reportsPerHour'
    | 'reportsDirectory'
    | 'rabbitMq'
  >;
  readonly database: Database;
  readonly logger: Logger;
  readonly clock: Clock;
}

/** Arma la aplicación completa sin abrir un puerto: así las pruebas usan la misma que producción. */
export async function createApp({ config, database, logger, clock }: AppDependencies): Promise<FastifyInstance> {
  const featureProblems = { ...accountsProblems, ...tasksProblems, ...reportsProblems };
  const server = await createHttpServer({ logger, featureProblems });
  const ids = new UuidV7Generator(clock);
  registerMetrics(server, {
    database,
    clock,
    logger,
    rabbitMq: config.rabbitMq,
    countRecentReports: (period) => countRecentReports(database, period),
  });
  await server.register(healthRoutes(() => pingDatabase(database)));
  const authenticate = await registerAccounts(server, {
    database,
    clock,
    ids,
    securityLog: new LoggedSecurityEvents(logger),
    masterKey: config.masterKey,
    publicOrigin: config.publicOrigin,
  });
  const { requestsPerMinute, tasksPerPerson, reportsPerHour, reportsDirectory } = config;
  await registerPrivateArea(server, { authenticate, requestsPerMinute }, async (area) => {
    await registerTasks(area, { database, clock, ids, tasksPerPerson });
    await registerReports(area, { database, clock, ids, reportsPerHour, reportsDirectory });
  });
  return server;
}
