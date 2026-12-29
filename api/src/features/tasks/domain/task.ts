import type { Branded } from '../../../shared/domain/branded.ts';
import type { TaskDescription, TaskTitle } from './task-text.ts';
import { TransitionNotAllowedError } from './tasks.errors.ts';

export type TaskId = Branded<string, 'TaskId'>;

export const TASK_STATUSES = ['pending', 'in_progress', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Lo que escribe la persona. */
export interface TaskContent {
  readonly title: TaskTitle;
  readonly description: TaskDescription;
}

interface TaskBase extends TaskContent {
  readonly id: TaskId;
  readonly createdAt: Date;
  /** Sube con cada cambio. Sirve para notar que alguien más la editó (FR-09). */
  readonly version: number;
}

/** Cada estado trae sus fechas: una completada sin fecha de fin no se puede ni escribir. */
export type TaskProgress =
  | { readonly status: 'pending'; readonly startedAt: null; readonly completedAt: null }
  | { readonly status: 'in_progress'; readonly startedAt: Date; readonly completedAt: null }
  | { readonly status: 'completed'; readonly startedAt: Date; readonly completedAt: Date };

export type Task = TaskBase & TaskProgress;

const NOT_STARTED = { status: 'pending', startedAt: null, completedAt: null } as const;

export function createTask(id: TaskId, { title, description }: TaskContent, now: Date): Task {
  return { id, title, description, createdAt: now, version: 1, ...NOT_STARTED };
}

/** BR-09: si el reloj del servidor se atrasa, la fecha nueva es la del paso anterior y nunca una más antigua. */
function notBefore(now: Date, previous: Date): Date {
  return now > previous ? now : previous;
}

/** BR-01 y BR-02: todos los pasos que puede dar una tarea, y qué pasa con sus fechas. Lo que no está aquí no se puede. */
function progressTo(task: Task, target: TaskStatus, now: Date): TaskProgress | undefined {
  switch (task.status) {
    case 'pending':
      if (target !== 'in_progress') return undefined;
      return { status: target, startedAt: notBefore(now, task.createdAt), completedAt: null };
    case 'in_progress':
      if (target === 'pending') return NOT_STARTED;
      if (target !== 'completed') return undefined;
      return { status: target, startedAt: task.startedAt, completedAt: notBefore(now, task.startedAt) };
    case 'completed':
      if (target !== 'in_progress') return undefined;
      return { status: target, startedAt: task.startedAt, completedAt: null };
  }
}

/** Pedir el estado que ya tiene devuelve la misma tarea: repetir una acción no es un error (FR-08). */
export function moveTask(task: Task, target: TaskStatus, now: Date): Task {
  if (task.status === target) return task;
  const progress = progressTo(task, target, now);
  if (progress === undefined) throw new TransitionNotAllowedError();
  return { ...task, ...progress, version: task.version + 1 };
}

/** Escribir lo mismo que ya dice devuelve la misma tarea. */
export function rewriteTask(task: Task, { title, description }: TaskContent): Task {
  if (task.title === title && task.description === description) return task;
  return { ...task, title, description, version: task.version + 1 };
}
