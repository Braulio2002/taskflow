import type * as z from 'zod/mini';
import { ApiError } from '../../../shared/services/api-error.ts';
import { requestApi, type ApiRequest } from '../../../shared/services/http-client.ts';
import { sessionStore } from '../store/session.store.ts';

/**
 * Pide algo en nombre de quien ingresó. El permiso dura minutos: si la API ya no lo acepta, se renueva y la petición se
 * repite una vez. Si la sesión terminó o ahora es de otra persona, no se repite: la pantalla ya está cambiando.
 */
export async function requestPrivateApi<Schema extends z.ZodMiniType>(
  request: ApiRequest<Schema>,
): Promise<z.infer<Schema>> {
  const session = await sessionStore.current();
  if (session.status === 'signed-out') return requestApi(request);
  try {
    return await requestApi({ ...request, accessToken: session.accessToken });
  } catch (error) {
    if (!(error instanceof ApiError && error.is('UNAUTHENTICATED'))) throw error;
    const renewed = await sessionStore.renew(session.accessToken);
    if (renewed.status === 'signed-out' || renewed.user.id !== session.user.id) throw error;
    return requestApi({ ...request, accessToken: renewed.accessToken });
  }
}
