import type { FastifyPluginAsync } from 'fastify';

/**
 * `live`: el proceso responde. `ready`: además puede atender, es decir, llega a su base.
 * RabbitMQ no cuenta: sin cola se sigue trabajando (FR-12). El proxy no publica estas rutas.
 */
export function healthRoutes(checkDatabase: () => Promise<void>): FastifyPluginAsync {
  return async (server) => {
    server.get('/health/live', { schema: { hide: true } }, async () => ({ status: 'ok' }));
    server.get('/health/ready', { schema: { hide: true } }, async () => {
      await checkDatabase();
      return { status: 'ok' };
    });
  };
}
