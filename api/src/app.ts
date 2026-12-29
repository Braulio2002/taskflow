import type { FastifyInstance } from 'fastify';
import { pingDatabase, type Database } from './core/database/database.ts';
import { healthRoutes } from './core/http/health.routes.ts';
import { createHttpServer } from './core/http/http-server.ts';
import type { Logger } from './core/logging/logger.ts';

export interface AppDependencies {
  readonly database: Database;
  readonly logger: Logger;
}

/** Arma la aplicación completa sin abrir un puerto: así las pruebas usan la misma que producción. */
export async function createApp({ database, logger }: AppDependencies): Promise<FastifyInstance> {
  const server = await createHttpServer({ logger, featureProblems: {} });
  await server.register(healthRoutes(() => pingDatabase(database)));
  return server;
}
