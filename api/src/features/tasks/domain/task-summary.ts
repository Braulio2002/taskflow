import type { TaskStatus } from './task.ts';

export interface TaskSummary {
  readonly counts: Readonly<Record<TaskStatus, number>>;
  /** Desde que se crea una tarea hasta que se completa (BR-03). Sin completadas no hay promedio. */
  readonly averageResolutionSeconds: number | null;
}

/** BR-08: se promedia en milisegundos y se entrega en segundos enteros, hacia abajo. El worker calcula igual. */
export function averageResolutionSeconds(totalMilliseconds: number, completed: number): number | null {
  return completed === 0 ? null : Math.floor(totalMilliseconds / (completed * 1000));
}
