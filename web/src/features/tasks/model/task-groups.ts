import type { Task, TaskStatus } from '../types/task.ts';
import { TASK_STATUSES } from './task-status.ts';

/** En la lista de siempre, cuántas tareas se ven de cada grupo antes de ofrecer verlas todas. */
const PREVIEW_LIMITS: Readonly<Record<TaskStatus, number>> = { in_progress: Infinity, pending: 6, completed: 0 };

export interface TaskGroup {
  readonly status: TaskStatus;
  /** Todas las que hay, se vean o no. */
  readonly total: number;
  readonly tasks: readonly Task[];
  /** Se ven solo algunas, y falta el acceso a las demás. */
  readonly isPreview: boolean;
}

export interface TaskGroupsOptions {
  readonly counts: Readonly<Record<TaskStatus, number>>;
  readonly tasks: Readonly<Record<TaskStatus, readonly Task[]>>;
  /** El único grupo que se quiere ver. */
  readonly only: TaskStatus | undefined;
  /** Una búsqueda muestra todo lo que encontró. */
  readonly isSearching: boolean;
}

export function toTaskGroups({ counts, tasks, only, isSearching }: TaskGroupsOptions): TaskGroup[] {
  const isFull = only !== undefined || isSearching;
  const statuses = TASK_STATUSES.filter((status) => (only === undefined ? counts[status] > 0 : status === only));
  return statuses.map((status) => {
    const limit = isFull ? Infinity : PREVIEW_LIMITS[status];
    const total = counts[status];
    return { status, total, tasks: tasks[status].slice(0, limit), isPreview: total > limit };
  });
}
