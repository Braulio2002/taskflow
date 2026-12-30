import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import {
  fastify,
  LogController,
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Logger } from '../logging/logger.ts';
import { requestContext } from '../logging/request-context.ts';
import { ErrorTranslator } from './error-translator.ts';
import { isProbeRoute } from './health.routes.ts';
import { openapiOptions } from './openapi.ts';
import { HttpProblemError, type ProblemCatalog } from './problem.ts';

const CORRELATION_HEADER = 'x-correlation-id';

const BODY_LIMIT_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

const correlationIdSchema = z.uuidv4();

interface Options {
  readonly logger: Logger;
  readonly featureProblems: ProblemCatalog;
}

/** El servidor con lo que comparten todas las rutas: código de seguimiento, registros, errores y contrato. */
export async function createHttpServer({ logger, featureProblems }: Options): Promise<FastifyInstance> {
  const loggerInstance: FastifyBaseLogger = logger;
  const server = fastify({
    loggerInstance,
    // Fastify registraría la dirección completa, con lo que la persona buscó. Abajo va la ruta sin sus datos.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: BODY_LIMIT_BYTES,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // La dirección de la persona la informa el proxy propio, que llega desde la red privada de Docker y reemplaza la
    // cabecera que haya enviado el navegador.
    trustProxy: 'uniquelocal',
    requestIdHeader: false,
    genReqId: (request) => {
      const received = correlationIdSchema.safeParse(request.headers[CORRELATION_HEADER]);
      return received.success ? received.data : randomUUID();
    },
  });
  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);

  followRequests(server, logger);
  releaseConnectionsOnClose(server);
  answerErrors(server, logger, new ErrorTranslator(featureProblems));

  await server.register(cookie);
  await server.register(swagger, openapiOptions);
  return server;
}

function followRequests(server: FastifyInstance, logger: Logger): void {
  const enterContext = (request: FastifyRequest, _reply: FastifyReply, done: () => void): void => {
    requestContext.run({ correlationId: request.id }, done);
  };
  server.addHook('onRequest', enterContext);
  // Leer el cuerpo corta el hilo de la petición, así que se retoma antes de validar.
  server.addHook('preValidation', enterContext);

  server.addHook('onRequest', async (request, reply) => {
    void reply.header(CORRELATION_HEADER, request.id).header('cache-control', 'no-store');
  });
  server.addHook('onResponse', async (request, reply) => {
    const details = {
      correlationId: request.id,
      method: request.method,
      route: request.routeOptions.url ?? 'unknown',
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    };
    // La sonda de salud y las métricas se piden cada pocos segundos: solo interesan cuando fallan.
    const isRoutineProbe = isProbeRoute(details.route) && reply.statusCode < 400;
    if (!isRoutineProbe) logger.info(details, 'request completed');
  });
}

/**
 * Al apagarse, el servidor espera a que se cierren sus conexiones, y Nginx las deja abiertas para la próxima petición.
 * La de una petición en curso se cierra junto con su respuesta; las que no hacían nada las cierra Fastify.
 */
function releaseConnectionsOnClose(server: FastifyInstance): void {
  let isClosing = false;
  server.addHook('preClose', (done) => {
    isClosing = true;
    done();
  });
  server.addHook('onSend', async (_request, reply) => {
    if (isClosing) void reply.header('connection', 'close');
  });
}

function answerErrors(server: FastifyInstance, logger: Logger, translator: ErrorTranslator): void {
  const answer = (error: unknown, request: FastifyRequest, reply: FastifyReply): FastifyReply => {
    const { problem, retryAfterSeconds, isUnexpected } = translator.translate(error, request.id);
    if (isUnexpected) logger.error({ correlationId: request.id, code: problem.code, error }, 'request failed');
    if (retryAfterSeconds !== undefined) void reply.header('retry-after', retryAfterSeconds);
    if (problem.code === 'UNAUTHENTICATED') void reply.header('www-authenticate', 'Bearer');
    return reply
      .code(problem.status)
      .type('application/problem+json')
      .serializer((payload: unknown) => JSON.stringify(payload))
      .send(problem);
  };
  server.setErrorHandler(answer);
  server.setNotFoundHandler((request, reply) => answer(new HttpProblemError('ROUTE_NOT_FOUND'), request, reply));
}
