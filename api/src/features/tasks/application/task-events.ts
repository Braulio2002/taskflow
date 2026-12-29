import type { NewEvent } from '../../../shared/application/event-recorder.ts';
import type { Task, TaskId } from '../domain/task.ts';

/** Lleva cómo quedó la tarea, y solo lo que el reporte usa: la descripción nunca sale de la API (BR-06). */
export function taskSaved(
  type: 'task.created' | 'task.edited' | 'task.status-changed',
  { id, title, status, createdAt, completedAt }: Task,
  occurredAt: Date,
): NewEvent {
  const task = {
    id,
    title,
    status,
    createdAt: createdAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
  };
  return { type, taskId: id, data: { task }, occurredAt };
}

export function taskDeleted(taskId: TaskId, occurredAt: Date): NewEvent {
  return { type: 'task.deleted', taskId, data: { taskId }, occurredAt };
}
