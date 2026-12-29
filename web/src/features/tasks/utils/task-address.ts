import { TASK_STATUSES } from '../model/task-status.ts';
import type { TaskView } from '../types/task.ts';

export const TASKS_PATH = '/tasks';
/** La lista y una tarea son la misma página: en escritorio se ven juntas. */
export const TASKS_ROUTE = `${TASKS_PATH}/:taskId?`;

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Una dirección escrita a mano puede traer cualquier cosa. */
export function isTaskId(text: string): boolean {
  return UUID.test(text);
}

export function readView(query: string): TaskView {
  const parameters = new URLSearchParams(query);
  const search = parameters.get('search') ?? undefined;
  const status = TASK_STATUSES.find((candidate) => candidate === parameters.get('status'));
  // Una búsqueda mira los tres grupos.
  return { search, status: search === undefined ? status : undefined };
}

/** La dirección de una vista de la lista y, si se da, de la tarea que se ve con ella. */
export function toAddress({ search, status }: TaskView, taskId?: string): string {
  const parameters = new URLSearchParams();
  if (search !== undefined) parameters.set('search', search);
  if (status !== undefined) parameters.set('status', status);
  const query = parameters.toString();
  const path = taskId === undefined ? TASKS_PATH : `${TASKS_PATH}/${encodeURIComponent(taskId)}`;
  return query === '' ? path : `${path}?${query}`;
}
