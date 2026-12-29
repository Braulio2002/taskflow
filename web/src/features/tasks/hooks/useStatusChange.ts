import { useMutation } from '@tanstack/react-query';
import { use } from 'react';
import { ApiError } from '../../../shared/services/api-error.ts';
import { TASK_STATUSES } from '../model/task-status.ts';
import { changeTaskStatus } from '../services/tasks.service.ts';
import type { Task, TaskStatus } from '../types/task.ts';
import { taskEvents } from './taskEvents.ts';
import { changesOf, useIsTaskBusy, useTaskCache } from './useTaskCache.ts';

/**
 * FR-08: empezar, completar, reabrir o devolver a pendientes. No se adelanta el resultado: las fechas, el promedio y las
 * cifras los decide la API, y así la pantalla cambia una sola vez y con lo que quedó guardado.
 */
export function useStatusChange(task: Task) {
  const report = use(taskEvents);
  const cache = useTaskCache();
  const { mutate } = useMutation({
    ...changesOf(task),
    mutationFn: (status: TaskStatus) => changeTaskStatus(task.id, status),
    onSuccess: async (changed) => {
      await cache.refresh([task.status, changed.status]);
      await cache.store(changed);
      report({ kind: changed.status === 'completed' ? 'completed' : 'moved', task: changed });
    },
    onError: async (error, status) => {
      if (error instanceof ApiError && error.is('TASK_NOT_FOUND')) {
        await cache.refresh(TASK_STATUSES);
        report({ kind: 'missing', task });
      } else if (error instanceof ApiError && error.is('TRANSITION_NOT_ALLOWED')) {
        await cache.reload(task);
        report({ kind: 'changed-meanwhile', task });
      } else {
        report({ kind: 'change-failed', task, status });
      }
    },
  });

  return {
    change: (status: TaskStatus): void => {
      if (!cache.isBusy(task.id)) mutate(status);
    },
    isBusy: useIsTaskBusy(task.id),
  };
}
