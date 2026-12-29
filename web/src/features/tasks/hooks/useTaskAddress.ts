import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { TaskView } from '../types/task.ts';
import { readView, toAddress } from '../utils/task-address.ts';

/** Qué se está viendo, según la dirección: así se puede recargar, compartir y volver atrás. */
export function useTaskAddress() {
  const { taskId } = useParams();
  const { pathname, search: query } = useLocation();
  const navigate = useNavigate();
  const view = useMemo(() => readView(query), [query]);

  /** Cambia lo que se ve sin dejar un paso en el historial: escribir una búsqueda no es ir a otra página. */
  const replaceView = useCallback(
    (next: TaskView) => {
      void navigate(toAddress(next, taskId), { replace: true, preventScrollReset: true });
    },
    [navigate, taskId],
  );

  return { address: pathname + query, taskId, view, navigate, replaceView };
}
