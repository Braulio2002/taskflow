import type { TaskStatus } from '../types/task.ts';

/** Con qué nombre se guarda cada respuesta. Al cambiar de persona se borra todo, en `App.tsx`. */
export const taskKeys = {
  all: ['tasks'],
  lists: ['tasks', 'list'],
  listsOf: (status: TaskStatus) => ['tasks', 'list', status],
  list: (status: TaskStatus, search: string) => ['tasks', 'list', status, search],
  summaries: ['tasks', 'summary'],
  summary: (search: string) => ['tasks', 'summary', search],
  detail: (id: string) => ['tasks', 'detail', id],
  /** Lo que se está guardando. */
  creation: ['tasks', 'create'],
  changes: ['tasks', 'change'],
  changesOf: (id: string) => ['tasks', 'change', id],
} as const;
