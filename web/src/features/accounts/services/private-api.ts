import type * as z from 'zod/mini';
import { ApiError } from '../../../shared/services/api-error.ts';
import {
  requestApi,
  requestFile,
  type ApiCall,
  type ApiFile,
  type ApiRequest,
} from '../../../shared/services/http-client.ts';
import { sessionStore } from '../store/session.store.ts';

/** Pide algo en nombre de quien ingresó. */
export function requestPrivateApi<Schema extends z.ZodMiniType>(request: ApiRequest<Schema>): Promise<z.infer<Schema>> {
  return askAsUser((accessToken) => requestApi({ ...request, accessToken }));
}

/** Pide un archivo de quien ingresó. Si mientras llegaba cerró su sesión no lo devuelve: ya no está para recibirlo. */
export async function requestPrivateFile(call: ApiCall): Promise<ApiFile | undefined> {
  const before = await sessionStore.current();
  const file = await askAsUser((accessToken) => requestFile({ ...call, accessToken }));
  const after = await sessionStore.current();
  const isSamePerson =
    before.status === 'signed-in' && after.status === 'signed-in' && before.user.id === after.user.id;
  return isSamePerson ? file : undefined;
}

/**
 * El permiso dura minutos: si la API ya no lo acepta, se renueva y la petición se repite una vez. Si la sesión terminó o
 * ahora es de otra persona, no se repite: la pantalla ya está cambiando.
 */
async function askAsUser<Answer>(ask: (accessToken: string | undefined) => Promise<Answer>): Promise<Answer> {
  const session = await sessionStore.current();
  if (session.status === 'signed-out') return ask(undefined);
  try {
    return await ask(session.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError && error.is('UNAUTHENTICATED'))) throw error;
    const renewed = await sessionStore.renew(session.accessToken);
    if (renewed.status === 'signed-out' || renewed.user.id !== session.user.id) throw error;
    return ask(renewed.accessToken);
  }
}
