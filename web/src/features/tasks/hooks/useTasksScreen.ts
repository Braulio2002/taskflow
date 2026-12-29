import { useEffect, useEffectEvent } from 'react';
import { TASK_STATUSES } from '../model/task-status.ts';
import type { TaskEvent } from '../types/task-event.ts';
import type { Task } from '../types/task.ts';
import { toAddress } from '../utils/task-address.ts';
import { useTaskInUse } from './taskInUse.ts';
import { useIsPhone } from './useIsPhone.ts';
import { useShownTask } from './useShownTask.ts';
import { useTaskAddress } from './useTaskAddress.ts';
import { useTaskBoard } from './useTaskBoard.ts';
import { useTaskCache } from './useTaskCache.ts';
import { useTaskEvents } from './useTaskEvents.ts';

/** Une lo que se ve con lo que pasa: la lista, la tarea elegida y cómo terminó el último cambio. */
export function useTasksScreen() {
  const { address, taskId, view, navigate, replaceView } = useTaskAddress();
  const isPhone = useIsPhone();
  const cache = useTaskCache();
  const list = useTaskBoard(view);
  const { open: keepTask, isInUse } = useTaskInUse();
  const { events, latest, goneId, report, dismiss } = useTaskEvents(follow);
  const shown = useShownTask({
    addressedId: taskId,
    status: view.status,
    firstId: list.board?.firstId,
    goneId,
    isPhone,
  });
  useMissing(shown.missing, (task) => {
    void cache.refresh(TASK_STATUSES);
    report({ kind: 'missing', task });
  });

  // La dirección de una eliminada ya no lleva a ninguna, tampoco si se vuelve atrás hasta ella.
  useEffect(() => {
    if (taskId !== undefined && taskId === goneId) void navigate(toAddress(view), { replace: true });
  }, [taskId, goneId, view, navigate]);

  function follow(event: TaskEvent): void {
    const { kind, task } = event;
    if (kind === 'created' && canFollow(event.from)) {
      void navigate(toAddress(view, task.id), { preventScrollReset: true });
    }
    if (kind === 'deleted' || kind === 'missing') cache.forget(task.id);
  }

  /** La recién creada pasa a verse solo si no interrumpe. En el celular se sigue en la lista, para escribir otra. */
  function canFollow(from: string): boolean {
    return !isPhone && !isInUse() && from === address;
  }

  /** La primera se ve sin estar en la dirección. Al editarla se escribe ahí: si la ventana se angosta, sigue siendo esa. */
  function putInAddress(): void {
    if (shown.id === taskId) return;
    void navigate(toAddress(view, shown.id), { replace: true, preventScrollReset: true });
  }

  return { view, replaceView, isPhone, list, shown, events, latest, report, dismiss, putInAddress, keepTask };
}

function useMissing(task: Task | undefined, onMissing: (task: Task) => void): void {
  const tell = useEffectEvent(onMissing);
  useEffect(() => {
    if (task !== undefined) tell(task);
  }, [task]);
}
