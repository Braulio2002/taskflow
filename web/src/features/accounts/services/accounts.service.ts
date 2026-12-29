import * as z from 'zod/mini';
import { requestApi } from '../../../shared/services/http-client.ts';
import type { Credentials, Registration } from '../schemas/access-forms.schema.ts';
import { sessionSchema, type OpenSession } from '../schemas/session.schema.ts';

export async function registerUser(registration: Registration): Promise<OpenSession> {
  return requestApi({ method: 'POST', path: '/users', body: registration, schema: sessionSchema });
}

export async function signIn(credentials: Credentials): Promise<OpenSession> {
  return requestApi({ method: 'POST', path: '/sessions', body: credentials, schema: sessionSchema });
}

/** Recupera la sesión con la cookie, que ningún script puede leer. */
export async function renewSession(): Promise<OpenSession> {
  return requestApi({ method: 'POST', path: '/sessions/current/tokens', schema: sessionSchema });
}

export async function signOut(): Promise<void> {
  await requestApi({ method: 'DELETE', path: '/sessions/current', schema: z.undefined() });
}
