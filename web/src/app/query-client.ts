import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../shared/services/api-error.ts';

/** Un solo reintento, y solo si repetir puede cambiar algo: un rechazo de la API sería el mismo rechazo. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  return failureCount === 0 && error instanceof ApiError && error.isTemporary;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // Sin «always», al perder la conexión la petición queda en pausa y la pantalla, cargando para siempre.
      queries: { networkMode: 'always', retry: shouldRetry },
      mutations: { networkMode: 'always' },
    },
  });
}
