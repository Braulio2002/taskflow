import { matchMutation, MutationCache, QueryClient } from '@tanstack/react-query';
import { reportKeys } from '../features/reports/index.ts';
import { taskKeys } from '../features/tasks/index.ts';
import { ApiError } from '../shared/services/api-error.ts';

/** Un solo reintento, y solo si repetir puede cambiar algo: un rechazo de la API sería el mismo rechazo. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  return failureCount === 0 && error instanceof ApiError && error.isTemporary;
}

export function createQueryClient(): QueryClient {
  const mutationCache = new MutationCache();
  const queryClient = new QueryClient({
    mutationCache,
    defaultOptions: {
      // Sin «always», al perder la conexión la petición queda en pausa y la pantalla, cargando para siempre.
      queries: { networkMode: 'always', retry: shouldRetry },
      mutations: { networkMode: 'always' },
    },
  });
  followTaskChanges(mutationCache, queryClient);
  return queryClient;
}

/**
 * Cuando una tarea cambia, el último reporte puede quedar desactualizado (FR-16). Se vuelve a pedir aunque no se esté
 * viendo: así, al llegar a su página ya está al día. También si el cambio falló: pudo perderse solo la respuesta.
 */
function followTaskChanges(mutationCache: MutationCache, queryClient: QueryClient): void {
  mutationCache.subscribe((event) => {
    if (event.type !== 'updated' || !matchMutation({ mutationKey: taskKeys.all }, event.mutation)) return;
    if (event.action.type !== 'success' && event.action.type !== 'error') return;
    void queryClient.invalidateQueries({ queryKey: reportKeys.latest, refetchType: 'all' });
  });
}
