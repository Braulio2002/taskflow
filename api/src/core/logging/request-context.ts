import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  readonly correlationId: string;
  /** El mensaje que provocó este trabajo. Una petición del navegador no lo tiene. */
  readonly causationId?: string;
}

/** Acompaña a una petición o a un mensaje por todas sus llamadas: cada línea del registro lleva su código. */
export const requestContext = new AsyncLocalStorage<RequestContext>();
