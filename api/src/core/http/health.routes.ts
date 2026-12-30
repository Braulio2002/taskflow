import type { FastifyPluginAsync } from 'fastify';

export const METRICS_PATH = '/metrics';

/** Las rutas que consultan las herramientas y no las personas. */
export function isProbeRoute(route: string): boolean {
  return route === METRICS_PATH || route.startsWith('/health/');
}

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
