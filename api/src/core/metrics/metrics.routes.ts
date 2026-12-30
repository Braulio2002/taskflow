import type { FastifyInstance } from 'fastify';
import { collectDefaultMetrics, Registry } from '@prometheus-io/client';
import type { RabbitMqConfig } from '../config/config.ts';
import { METRICS_PATH } from '../http/health.routes.ts';
import { recordRequestDurations } from './http-metrics.ts';
import { RabbitMqProbe } from './rabbitmq-probe.ts';
import { StateMetrics, type StateMetricsDependencies } from './state-metrics.ts';

export interface MetricsDependencies extends Omit<StateMetricsDependencies, 'rabbitMq'> {
  readonly rabbitMq: RabbitMqConfig;
}

/**
 * `GET /metrics`, en el formato de Prometheus. Se llama antes de registrar las rutas, para medirlas todas. El proxy no
 * la publica. Cada copia de la API da las suyas: quien las recoge tiene que preguntar a cada una.
 */
export function registerMetrics(server: FastifyInstance, { rabbitMq, ...dependencies }: MetricsDependencies): void {
  // Un registro por aplicación y no el global: dos aplicaciones en el mismo proceso, como en las pruebas, no se mezclan.
  const processMetrics = new Registry();
  collectDefaultMetrics({ register: processMetrics });
  recordRequestDurations(server, processMetrics);

  const probe = new RabbitMqProbe(rabbitMq);
  const stateMetrics = new StateMetrics({ ...dependencies, rabbitMq: probe });
  server.addHook('onClose', () => probe.close());

  server.get(METRICS_PATH, { schema: { hide: true } }, async (_request, reply) => {
    const registry = Registry.merge([processMetrics, await stateMetrics.read()]);
    const text = await registry.metrics();
    return reply.type(registry.contentType).send(text);
  });
}
