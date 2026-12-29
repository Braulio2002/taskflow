import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { UserId } from '../../shared/domain/user-id.ts';
import { commonProblems, HttpProblemError, httpProblems } from './problem.ts';

const USER_ID = 'userId';

/** Dice de quién es el token, o falla con `UnauthenticatedError`. */
export type Authenticator = (accessToken: string | undefined) => Promise<UserId>;

export interface PrivateAreaOptions {
  readonly authenticate: Authenticator;
  /** Nginx limita por dirección; esto, por persona, aunque use muchas direcciones. */
  readonly requestsPerMinute: number;
}

/** Lo que llevan en el contrato todas las rutas de esta zona. */
export const privateRoute = { security: [{ accessToken: [] }] };
export const privateProblems = { UNAUTHENTICATED: httpProblems.UNAUTHENTICATED, ...commonProblems };

/** Todo lo que se registra aquí adentro exige un token: una ruta nueva nace protegida, sin que nadie lo recuerde. */
export async function registerPrivateArea(
  server: FastifyInstance,
  { authenticate, requestsPerMinute }: PrivateAreaOptions,
  registerRoutes: (area: FastifyInstance) => Promise<void>,
): Promise<void> {
  await server.register(async (area) => {
    area.decorateRequest(USER_ID, '');
    area.addHook('onRequest', async (request) => {
      request.setDecorator(USER_ID, await authenticate(readBearerToken(request)));
    });
    // Cuenta en la memoria de cada copia de la API: con dos copias, el tope real es el doble.
    await area.register(rateLimit, {
      max: requestsPerMinute,
      timeWindow: '1 minute',
      keyGenerator: userIdOf,
      errorResponseBuilder: () => new HttpProblemError('TOO_MANY_REQUESTS'),
    });
    await registerRoutes(area);
  });
}

/** La persona que hizo la petición. Solo existe dentro de la zona privada. */
export function userIdOf(request: FastifyRequest): UserId {
  return request.getDecorator<UserId>(USER_ID);
}

function readBearerToken(request: FastifyRequest): string | undefined {
  return /^bearer +(\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
}
