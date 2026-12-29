import * as z from 'zod/mini';
import { requestApi } from '../../../shared/services/http-client.ts';
import type { Credentials, Registration } from '../schemas/access-forms.schema.ts';
import { sessionSchema } from '../schemas/session.schema.ts';
import type { User } from '../types/user.ts';

export async function registerUser(registration: Registration): Promise<User> {
  const { user } = await requestApi({ method: 'POST', path: '/users', body: registration, schema: sessionSchema });
  return user;
}

export async function signIn(credentials: Credentials): Promise<User> {
  const { user } = await requestApi({ method: 'POST', path: '/sessions', body: credentials, schema: sessionSchema });
  return user;
}

/** Recupera la sesión con la cookie, que ningún script puede leer. */
export async function renewSession(): Promise<User> {
  const { user } = await requestApi({ method: 'POST', path: '/sessions/current/tokens', schema: sessionSchema });
  return user;
}

export async function signOut(): Promise<void> {
  await requestApi({ method: 'DELETE', path: '/sessions/current', schema: z.undefined() });
}
