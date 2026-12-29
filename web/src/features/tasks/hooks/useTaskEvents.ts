import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import type { TaskEvent } from '../types/task-event.ts';

export interface ReportedEvent {
  readonly event: TaskEvent;
  /** Distingue dos avisos seguidos con el mismo texto, para que el segundo también se anuncie. */
  readonly order: number;
}

/** Se perdió un texto y nada más lo dice. Vale hasta que la persona cierre el aviso, o hasta que guarde esa tarea. */
function isStillLost({ kind, task }: TaskEvent, next: TaskEvent): boolean {
  if (kind !== 'edit-failed') return false;
  return task.id !== next.task.id || (next.kind !== 'edited' && next.kind !== 'edit-failed');
}

/**
 * El último cambio que terminó y, antes que él, los textos que se perdieron. `onEvent` lo atiende con lo que la página
 * muestra en ese momento, no al pedirlo.
 */
export function useTaskEvents(onEvent: (event: TaskEvent) => void) {
  const [events, setEvents] = useState<readonly ReportedEvent[]>([]);
  const [goneId, setGoneId] = useState<string>();
  const attend = useEffectEvent(onEvent);
  const latest = events.at(-1);

  useEffect(() => {
    if (latest !== undefined) attend(latest.event);
  }, [latest]);

  const report = useCallback((event: TaskEvent) => {
    setEvents((previous) => [
      ...previous.filter((reported) => isStillLost(reported.event, event)),
      { event, order: (previous.at(-1)?.order ?? 0) + 1 },
    ]);
    if (event.kind === 'deleted' || event.kind === 'missing') setGoneId(event.task.id);
  }, []);
  const dismiss = useCallback((order: number) => {
    setEvents((previous) => previous.filter((reported) => reported.order !== order));
  }, []);

  return { events, latest, goneId, report, dismiss };
}
