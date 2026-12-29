import { queryOptions, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { reportKeys } from '../constants/report.query-keys.ts';
import { fetchLatestReport } from '../services/reports.service.ts';
import type { Report } from '../types/report.ts';

const POLLING_MS = 1000;

interface Known {
  readonly data: Report | null | undefined;
  readonly error: Error | null;
  /** Cuándo llegó la última respuesta buena y cuándo se falló por última vez. */
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
}

/**
 * Un corte de conexión no dice nada del reporte: se sigue preguntando por él mientras la API pueda estar esperándolo.
 * Pasado ese tiempo sin una respuesta, ya no se sabe cómo terminó. No depende de que el reloj del equipo esté en hora.
 */
function isOutOfReach({ data, error, dataUpdatedAt, errorUpdatedAt }: Known): boolean {
  if (data?.status !== 'in_progress' || error === null) return false;
  return errorUpdatedAt - dataUpdatedAt >= data.expiresAt.getTime() - data.requestedAt.getTime();
}

const latestOptions = queryOptions({
  queryKey: reportKeys.latest,
  queryFn: ({ signal }) => fetchLatestReport(signal),
  refetchInterval: ({ state }) => (state.data?.status === 'in_progress' && !isOutOfReach(state) ? POLLING_MS : false),
});

/** El último reporte. Mientras está en marcha pregunta por él cada segundo (FR-13). */
export function useLatestReport() {
  const query = useQuery(latestOptions);
  const { data: report, isFetching, refetch } = query;
  const [lastError, setLastError] = useState(query.error);
  // Al reintentar lo que nunca llegó, la consulta olvida el error. La pantalla no: así no parpadea ni se pierde el foco.
  if (query.error !== null && query.error !== lastError) setLastError(query.error);
  const hasTimedOut = report?.status === 'failed' && report.failureCode === 'REPORT_TIMED_OUT';

  // Pudo terminar después del límite, y entonces está listo (FR-15).
  useEffect(() => {
    if (!hasTimedOut) return undefined;
    const lookAgain = (): void => {
      void refetch({ cancelRefetch: false });
    };
    window.addEventListener('focus', lookAgain);
    return () => {
      window.removeEventListener('focus', lookAgain);
    };
  }, [hasTimedOut, refetch]);

  return {
    report,
    /** No hay nada que mostrar, y por qué. */
    failure: report === undefined || isOutOfReach(query) ? lastError : null,
    /** Se ve lo último que llegó, porque no se pudo volver a pedir. */
    isStale: query.isRefetchError && report?.status !== 'in_progress',
    isFetching,
    reload: (): void => {
      void refetch();
    },
  };
}
