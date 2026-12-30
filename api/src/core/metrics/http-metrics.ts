import type { FastifyInstance } from 'fastify';
import { Histogram, type Registry } from '@prometheus-io/client';
import { isProbeRoute } from '../http/health.routes.ts';

// En segundos. Incluyen las metas de NFR-01 (0.2), NFR-02 (0.3) y NFR-03 (5), además de 1.
const BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5, 10];

/** De un solo histograma salen las peticiones, los errores y la duración de cada ruta. */
export function recordRequestDurations(server: FastifyInstance, registry: Registry): void {
  const durations = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Time to answer a request, by route template',
    labelNames: ['method', 'route', 'status'],
    buckets: BUCKETS,
    registers: [registry],
  });
  server.addHook('onResponse', (request, reply, done) => {
    // La plantilla y nunca la dirección pedida: si no, cualquiera crearía series nuevas con solo inventar direcciones.
    const route = request.routeOptions.url ?? 'unknown';
    if (!isProbeRoute(route)) {
      durations.observe({ method: request.method, route, status: reply.statusCode }, reply.elapsedTime / 1000);
    }
    done();
  });
}
