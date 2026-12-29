import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  readonly correlationId: string;
}

/** Acompaña a la petición por todas sus llamadas: así cada línea del registro lleva su código sin pasarlo a mano. */
export const requestContext = new AsyncLocalStorage<RequestContext>();
