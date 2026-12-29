import { useMutation } from '@tanstack/react-query';
import { use } from 'react';
import { deleteTask } from '../services/tasks.service.ts';
import type { Task } from '../types/task.ts';
import { taskEvents } from './taskEvents.ts';
import { changesOf, useIsTaskBusy, useTaskCache } from './useTaskCache.ts';

/** FR-10. Repetirlo es seguro: si la tarea ya no está, terminó bien. */
export function useTaskDeletion(task: Task) {
  const report = use(taskEvents);
  const cache = useTaskCache();
  const { mutate } = useMutation({
    ...changesOf(task),
    mutationFn: () => deleteTask(task.id),
    onSuccess: async () => {
      await cache.refresh([task.status]);
      report({ kind: 'deleted', task });
    },
    onError: () => {
      report({ kind: 'deletion-failed', task });
    },
  });

  return {
    remove: (onFailed?: () => void): void => {
      if (!cache.isBusy(task.id)) mutate(undefined, { onError: () => onFailed?.() });
    },
    isBusy: useIsTaskBusy(task.id),
  };
}
