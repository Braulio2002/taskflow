import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { taskKeys } from '../constants/task.query-keys.ts';
import { TASK_STATUSES } from '../model/task-status.ts';
import type { Task, TaskStatus } from '../types/task.ts';

/** Los cambios de una misma tarea van en fila: completar y deshacer nunca se cruzan. Los de otra no esperan. */
export function changesOf(task: Task) {
  return { mutationKey: taskKeys.changesOf(task.id), scope: { id: `task-${task.id}` } };
}

/** Se está guardando un cambio de esta tarea, se haya pedido desde la lista, el detalle o un aviso. */
export function useIsTaskBusy(id: string): boolean {
  return useIsMutating({ mutationKey: taskKeys.changesOf(id) }) > 0;
}

/** Pone al día lo guardado después de un cambio. */
export function useTaskCache() {
  const queryClient = useQueryClient();

  /** Vuelve a pedir las cifras y las listas de esos estados. Termina cuando la pantalla ya las tiene. */
  async function refresh(statuses: Iterable<TaskStatus>): Promise<void> {
    const queryKeys = [taskKeys.summaries, ...Array.from(new Set(statuses), taskKeys.listsOf)];
    await Promise.all(queryKeys.map(async (queryKey) => queryClient.invalidateQueries({ queryKey })));
  }

  return {
    refresh,
    /** Lo mismo que `useIsTaskBusy`, pero en este instante: entre dos toques seguidos la pantalla no llega a cambiar. */
    isBusy: (id: string): boolean => queryClient.isMutating({ mutationKey: taskKeys.changesOf(id) }) > 0,
    /** Guarda lo que respondió la API. Una lectura que venía en camino traería lo de antes. */
    store: async (task: Task): Promise<void> => {
      const queryKey = taskKeys.detail(task.id);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, task);
    },
    /** La tarea ya no es como se veía: hay que volver a pedir todo lo que habla de ella. */
    reload: async (task: Task): Promise<void> => {
      await Promise.all([
        refresh(TASK_STATUSES),
        queryClient.invalidateQueries({ queryKey: taskKeys.detail(task.id) }),
      ]);
    },
    forget: (id: string): void => {
      queryClient.removeQueries({ queryKey: taskKeys.detail(id) });
    },
  };
}
