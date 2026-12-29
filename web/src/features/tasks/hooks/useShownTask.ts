import { useState } from 'react';
import { ApiError } from '../../../shared/services/api-error.ts';
import type { TaskStatus } from '../types/task.ts';
import { isTaskId } from '../utils/task-address.ts';
import { useTask } from './useTaskQueries.ts';

interface Options {
  /** La que dice la dirección. */
  readonly addressedId: string | undefined;
  /** El grupo que se ve solo: al cambiar de grupo se empieza otra vez por la primera. */
  readonly status: TaskStatus | undefined;
  readonly firstId: string | undefined;
  /** La última que se eliminó. */
  readonly goneId: string | undefined;
  readonly isPhone: boolean;
}

/**
 * La tarea que se ve. En una pantalla ancha siempre hay una al lado de la lista: mientras no se elija, la primera, que
 * se queda ahí aunque la lista cambie. En el celular solo la que se abrió.
 */
export function useShownTask(options: Options) {
  const { addressedId, isPhone } = options;
  const { id, hasOpenedOne, keep } = useShownId(options);
  const { data: task, error, isFetching, refetch } = useTask(id);
  // Solo se recuerda la que se llegó a ver: una dirección que no lleva a ninguna no puede volver a mostrarse.
  if (task !== undefined) keep(task.id);

  const isMissing = error instanceof ApiError && error.is('TASK_NOT_FOUND');
  const isAddressValid = addressedId === undefined || isTaskId(addressedId);
  return {
    id,
    task,
    error,
    isFetching,
    refetch,
    /** Se veía, y al volver a pedirla ya no estaba: la eliminaron en otro lugar. */
    missing: isMissing ? task : undefined,
    /** La dirección no lleva a ninguna tarea de esta persona (FR-11). */
    isUnknownAddress: !isAddressValid || (isMissing && task === undefined && id === addressedId),
    /** En el celular, si se está de vuelta en la lista después de ver una tarea. */
    isReturning: isPhone && hasOpenedOne && id === undefined,
  };
}

function useShownId({ addressedId, status, firstId, goneId, isPhone }: Options) {
  const [kept, setKept] = useState<{ readonly id: string; readonly status: TaskStatus | undefined }>();
  const [hasOpenedOne, setHasOpenedOne] = useState(false);
  const chosenId = addressedId !== undefined && isTaskId(addressedId) ? addressedId : undefined;
  const keptId = kept?.status === status ? kept?.id : undefined;

  const candidates = isPhone ? [chosenId] : [chosenId, keptId, firstId];
  const id = candidates.find((candidate) => candidate !== undefined && candidate !== goneId);
  if (id !== undefined && !hasOpenedOne) setHasOpenedOne(true);

  const keep = (seenId: string): void => {
    if (seenId !== keptId) setKept({ id: seenId, status });
  };
  return { id, hasOpenedOne, keep };
}
