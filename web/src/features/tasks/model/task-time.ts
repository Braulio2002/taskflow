import type { Task } from '../types/task.ts';

function measure(task: Task, now: Date): number {
  switch (task.status) {
    case 'pending':
      return now.getTime() - task.createdAt.getTime();
    case 'in_progress':
      return now.getTime() - task.startedAt.getTime();
    case 'completed':
      return task.completedAt.getTime() - task.createdAt.getTime();
  }
}

/** Lo que espera, lleva o tardó una tarea. Nunca es negativo, aunque el reloj del equipo esté atrasado. */
export function elapsedMs(task: Task, now: Date): number {
  return Math.max(0, measure(task, now));
}

/** Cuánto del promedio lleva, de 0 a 100. Sin promedio todavía no hay con qué comparar. */
export function progressPercent(elapsed: number, averageMs: number | undefined): number {
  if (averageMs === undefined || averageMs === 0) return 0;
  return Math.min(100, Math.round((100 * elapsed) / averageMs));
}
