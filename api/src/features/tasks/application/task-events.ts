import type { JsonObject, NewEvent } from '../../../shared/application/event-recorder.ts';
import type { Task, TaskId } from '../domain/task.ts';

/** Una tarea como la ve el worker: solo lo que el reporte usa. La descripción nunca sale de la API (BR-06). */
export function toWorkerTask({ id, title, status, createdAt, completedAt }: Task): JsonObject {
  return {
    id,
    title,
    status,
    createdAt: createdAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
  };
}

/** Lleva cómo quedó la tarea, y no qué cambió: así aplicarlo dos veces da lo mismo. */
export function taskSaved(
  type: 'task.created' | 'task.edited' | 'task.status-changed',
  task: Task,
  occurredAt: Date,
): NewEvent {
  return { type, taskId: task.id, data: { task: toWorkerTask(task) }, occurredAt };
}

export function taskDeleted(taskId: TaskId, occurredAt: Date): NewEvent {
  return { type: 'task.deleted', taskId, data: { taskId }, occurredAt };
}
