import { z } from 'zod';
import { parsedText } from '../../../core/http/parsed-text.ts';
import type { TaskPage } from '../application/list-tasks.use-case.ts';
import { parseSearch } from '../domain/search-text.ts';
import type { TaskSummary } from '../domain/task-summary.ts';
import { DESCRIPTION_LIMITS, parseTaskDescription, parseTaskTitle, TITLE_LIMITS } from '../domain/task-text.ts';
import { TASK_STATUSES, type Task, type TaskId } from '../domain/task.ts';
import type { TaskQuery } from '../application/tasks.ports.ts';
import { CURSOR_MAX_LENGTH, isCursorOf, parseTaskCursor, toTaskCursor } from './task-cursor.ts';

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const title = parsedText(parseTaskTitle, {
  description: `Hasta ${String(TITLE_LIMITS.characters)} caracteres visibles y ${String(TITLE_LIMITS.codePoints)} puntos de código`,
  minLength: 1,
  maxLength: TITLE_LIMITS.codePoints,
  example: 'Preparar la propuesta comercial',
});

const description = parsedText(parseTaskDescription, {
  description: `Hasta ${String(DESCRIPTION_LIMITS.characters)} caracteres visibles y ${String(DESCRIPTION_LIMITS.codePoints)} puntos de código`,
  maxLength: DESCRIPTION_LIMITS.codePoints,
});

const status = z.enum(TASK_STATUSES).meta({ id: 'TaskStatus' });

const search = parsedText(parseSearch, {
  description: 'Busca en el título, sin distinguir mayúsculas ni tildes. La ñ sí se distingue de la n',
  maxLength: TITLE_LIMITS.codePoints,
  example: 'propuesta',
}).optional();

export const createTaskBody = z.strictObject({ title, description: description.optional() }).meta({ id: 'NewTask' });

export const createTaskHeaders = z.object({
  'idempotency-key': z
    .uuid('IDEMPOTENCY_KEY_INVALID')
    .optional()
    .meta({ description: 'La misma en cada reintento de un envío: la tarea se crea una sola vez' }),
});

export const editTaskBody = z
  .strictObject({
    version: z.int().min(1).meta({ description: 'La que tenía la tarea cuando se leyó' }),
    title: title.optional(),
    description: description.optional(),
  })
  .refine((body) => body.title !== undefined || body.description !== undefined, 'NOTHING_TO_CHANGE')
  .meta({ id: 'TaskEdition' });

export const changeStatusBody = z.strictObject({ status }).meta({ id: 'TaskStatusChange' });

// En minúsculas, como lo entrega la base: el mismo identificador viaja después en un evento.
export const taskParams = z.object({
  id: z
    .uuid()
    .toLowerCase()
    .transform((id) => id as TaskId),
});

export const listTasksQuery = z
  .strictObject({
    status,
    search,
    cursor: parsedText(parseTaskCursor, {
      description: 'El `nextCursor` de la página anterior, con el mismo estado y la misma búsqueda',
      maxLength: CURSOR_MAX_LENGTH,
    }).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(PAGE_SIZE),
  })
  .refine((query) => query.cursor === undefined || isCursorOf(query.cursor, query), {
    path: ['cursor'],
    error: 'CURSOR_INVALID',
  });

export const summarizeTasksQuery = z.strictObject({ search });

export const taskResponse = z
  .object({
    id: z.uuid(),
    title: z.string(),
    description: z.string(),
    status,
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime().nullable(),
    version: z.int().min(1),
  })
  .meta({ id: 'Task' });

export const taskPageResponse = z
  .object({
    items: z.array(taskResponse).meta({ description: 'De la más nueva a la más antigua' }),
    nextCursor: z.string().nullable().meta({ description: '`null` si no hay más' }),
  })
  .meta({ id: 'TaskPage' });

export const taskSummaryResponse = z
  .object({
    total: z.int().min(0),
    pending: z.int().min(0),
    inProgress: z.int().min(0),
    completed: z.int().min(0),
    averageResolutionSeconds: z
      .int()
      .min(0)
      .nullable()
      .meta({ description: 'Desde que se crea hasta que se completa. `null` si no hay completadas' }),
  })
  .meta({ id: 'TaskSummary' });

export function toTaskResponse(task: Task): z.infer<typeof taskResponse> {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    createdAt: task.createdAt.toISOString(),
    startedAt: task.startedAt?.toISOString() ?? null,
    completedAt: task.completedAt?.toISOString() ?? null,
    version: task.version,
  };
}

export function toTaskPageResponse({ tasks, next }: TaskPage, query: TaskQuery): z.infer<typeof taskPageResponse> {
  return { items: tasks.map(toTaskResponse), nextCursor: next ? toTaskCursor(next, query) : null };
}

export function toTaskSummaryResponse(summary: TaskSummary): z.infer<typeof taskSummaryResponse> {
  const { pending, in_progress: inProgress, completed } = summary.counts;
  return {
    total: pending + inProgress + completed,
    pending,
    inProgress,
    completed,
    averageResolutionSeconds: summary.averageResolutionSeconds,
  };
}
