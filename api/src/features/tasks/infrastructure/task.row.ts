import type { Selectable } from 'kysely';
import type { TaskDescription, TaskTitle } from '../domain/task-text.ts';
import type { Task, TaskId, TaskProgress } from '../domain/task.ts';
import type { TasksTables } from './tasks.tables.ts';

export const TASK_COLUMNS = [
  'id',
  'title',
  'description',
  'status',
  'created_at',
  'started_at',
  'completed_at',
  'version',
] as const;

type TaskRow = Pick<Selectable<TasksTables['tasks']>, (typeof TASK_COLUMNS)[number]>;

export function toTask(row: TaskRow): Task {
  // Qué fechas lleva cada estado lo garantiza en la base la restricción tasks_dates_match_status_check.
  const progress = { status: row.status, startedAt: row.started_at, completedAt: row.completed_at } as TaskProgress;
  return {
    id: row.id as TaskId,
    title: row.title as TaskTitle,
    description: row.description as TaskDescription,
    createdAt: row.created_at,
    version: row.version,
    ...progress,
  };
}
