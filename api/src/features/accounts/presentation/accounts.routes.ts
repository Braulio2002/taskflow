import type { onRequestAsyncHookHandler } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  commonProblems,
  httpProblems,
  inputProblems,
  jsonResponse,
  problemResponses,
} from '../../../core/http/problem.ts';
import type { RegisterUser } from '../application/register-user.use-case.ts';
import type { RenewSession } from '../application/renew-session.use-case.ts';
import type { SignIn } from '../application/sign-in.use-case.ts';
import type { SignOut } from '../application/sign-out.use-case.ts';
import { SessionEndedError } from '../domain/accounts.errors.ts';
import { accountsProblems } from './accounts.problems.ts';
import { registerUserBody, sessionResponse, signInBody, toSessionResponse } from './accounts.schemas.ts';
import type { RefreshCookie } from './refresh-cookie.ts';

export interface AccountsRoutesOptions {
  readonly registerUser: RegisterUser;
  readonly signIn: SignIn;
  readonly renewSession: RenewSession;
  readonly signOut: SignOut;
  readonly refreshCookie: RefreshCookie;
  readonly requireSameOrigin: onRequestAsyncHookHandler;
}

type Server = Parameters<FastifyPluginAsyncZod>[0];

const tags = ['Cuentas'];
const { EMAIL_ALREADY_REGISTERED, INVALID_CREDENTIALS, TOO_MANY_ATTEMPTS, SESSION_ENDED } = accountsProblems;
const { CROSS_SITE_REQUEST } = httpProblems;

export const accountsRoutes: FastifyPluginAsyncZod<AccountsRoutesOptions> = async (server, options) => {
  addRegisterUser(server, options);
  addSignIn(server, options);
  addRenewSession(server, options);
  addSignOut(server, options);
};

function addRegisterUser(server: Server, { registerUser, refreshCookie }: AccountsRoutesOptions): void {
  const schema = {
    tags,
    operationId: 'registerUser',
    summary: 'Crear una cuenta y abrir su sesión',
    body: registerUserBody,
    response: {
      201: jsonResponse('La cuenta quedó creada y con la sesión abierta', sessionResponse),
      ...problemResponses({ ...inputProblems, EMAIL_ALREADY_REGISTERED, ...commonProblems }),
    },
  };
  server.post('/users', { schema }, async (request, reply) => {
    const granted = await registerUser.execute(request.body);
    refreshCookie.write(reply, granted.refreshToken);
    return reply.code(201).send(toSessionResponse(granted));
  });
}

function addSignIn(server: Server, { signIn, refreshCookie }: AccountsRoutesOptions): void {
  const schema = {
    tags,
    operationId: 'signIn',
    summary: 'Ingresar',
    body: signInBody,
    response: {
      201: jsonResponse('La sesión quedó abierta', sessionResponse),
      ...problemResponses({ ...inputProblems, INVALID_CREDENTIALS, TOO_MANY_ATTEMPTS, ...commonProblems }),
    },
  };
  server.post('/sessions', { schema }, async (request, reply) => {
    const granted = await signIn.execute({ ...request.body, clientAddress: request.ip });
    refreshCookie.write(reply, granted.refreshToken);
    return reply.code(201).send(toSessionResponse(granted));
  });
}

function addRenewSession(server: Server, options: AccountsRoutesOptions): void {
  const { renewSession, refreshCookie, requireSameOrigin } = options;
  const schema = {
    tags,
    operationId: 'renewSession',
    summary: 'Renovar la sesión con la cookie',
    response: {
      200: jsonResponse('Un token de acceso nuevo, y otra cookie', sessionResponse),
      ...problemResponses({ SESSION_ENDED, CROSS_SITE_REQUEST, ...commonProblems }),
    },
  };
  server.post('/sessions/current/tokens', { schema, onRequest: requireSameOrigin }, async (request, reply) => {
    const refreshToken = refreshCookie.read(request);
    try {
      if (refreshToken === undefined) throw new SessionEndedError();
      const granted = await renewSession.execute(refreshToken);
      refreshCookie.write(reply, granted.refreshToken);
      return await reply.code(200).send(toSessionResponse(granted));
    } catch (error) {
      // Una cookie que ya no sirve se borra: si no, el navegador la seguiría enviando.
      if (error instanceof SessionEndedError) refreshCookie.clear(reply);
      throw error;
    }
  });
}

function addSignOut(server: Server, { signOut, refreshCookie, requireSameOrigin }: AccountsRoutesOptions): void {
  const schema = {
    tags,
    operationId: 'signOut',
    summary: 'Cerrar la sesión',
    response: {
      204: z.undefined().meta({ description: 'La sesión quedó cerrada' }),
      ...problemResponses({ CROSS_SITE_REQUEST, ...commonProblems }),
    },
  };
  server.delete('/sessions/current', { schema, onRequest: requireSameOrigin }, async (request, reply) => {
    const refreshToken = refreshCookie.read(request);
    if (refreshToken !== undefined) await signOut.execute(refreshToken);
    refreshCookie.clear(reply);
    return reply.code(204).send();
  });
}
