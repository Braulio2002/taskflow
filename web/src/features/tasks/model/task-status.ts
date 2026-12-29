import type { TaskStatus } from '../types/task.ts';

/** Los grupos de la lista, en el orden en que se ven. */
export const TASK_STATUSES = ['in_progress', 'pending', 'completed'] as const satisfies readonly TaskStatus[];

/** El paso principal de cada estado: empezar, completar o reabrir (BR-01). */
export const NEXT_STATUS = {
  pending: 'in_progress',
  in_progress: 'completed',
  completed: 'in_progress',
} as const satisfies Record<TaskStatus, TaskStatus>;
