import * as z from 'zod/mini';
import { ApiError } from '../../../shared/services/api-error.ts';
import { requestPrivateApi } from '../../accounts/index.ts';
import { taskPageSchema, taskSchema, taskSummarySchema } from '../schemas/task-answers.schema.ts';
import type { Task, TaskContent, TaskPage, TaskStatus, TaskSummary } from '../types/task.ts';
import { toTask, toTaskPage, toTaskSummary } from './task.mapper.ts';

const PAGE_SIZE = '50';

export interface TaskListRequest {
  readonly status: TaskStatus;
  /** Vacía, no filtra. */
  readonly search: string;
  /** `null` pide la primera página. */
  readonly cursor: string | null;
}

const pathOf = (id: string): string => `/tasks/${encodeURIComponent(id)}`;

/** De la más nueva a la más antigua (FR-06). */
export async function fetchTasks({ status, search, cursor }: TaskListRequest, signal: AbortSignal): Promise<TaskPage> {
  const query = new URLSearchParams({ status, limit: PAGE_SIZE });
  if (search !== '') query.set('search', search);
  if (cursor !== null) query.set('cursor', cursor);
  const path = `/tasks?${query}`;
  return toTaskPage(await requestPrivateApi({ method: 'GET', path, schema: taskPageSchema, signal }));
}

/** Las cifras de todas las tareas o, con una búsqueda, las de sus resultados (FR-06). */
export async function fetchTaskSummary(search: string, signal: AbortSignal): Promise<TaskSummary> {
  const path = search === '' ? '/tasks/summary' : `/tasks/summary?${new URLSearchParams({ search })}`;
  return toTaskSummary(await requestPrivateApi({ method: 'GET', path, schema: taskSummarySchema, signal }));
}

export async function fetchTask(id: string, signal?: AbortSignal): Promise<Task> {
  return toTask(await requestPrivateApi({ method: 'GET', path: pathOf(id), schema: taskSchema, signal }));
}

/** Repetir un envío con la misma clave no duplica la tarea (FR-05). */
export async function createTask(content: TaskContent, idempotencyKey: string): Promise<Task> {
  const request = { method: 'POST', path: '/tasks', body: content, schema: taskSchema, idempotencyKey } as const;
  return toTask(await requestPrivateApi(request));
}

export async function changeTaskStatus(id: string, status: TaskStatus): Promise<Task> {
  const path = `${pathOf(id)}/status`;
  return toTask(await requestPrivateApi({ method: 'PUT', path, body: { status }, schema: taskSchema }));
}

/** Con la versión que se estaba editando: si la tarea ya cambió, la API no la pisa (FR-09). */
export async function updateTask(id: string, version: number, { title, description }: TaskContent): Promise<Task> {
  const body = { version, title, description };
  return toTask(await requestPrivateApi({ method: 'PATCH', path: pathOf(id), body, schema: taskSchema }));
}

export async function deleteTask(id: string): Promise<void> {
  try {
    await requestPrivateApi({ method: 'DELETE', path: pathOf(id), schema: z.undefined() });
  } catch (error) {
    // Ya no está, que es lo que se pedía: la borró un intento cuya respuesta se perdió, o se borró en otro lugar.
    if (!(error instanceof ApiError && error.is('TASK_NOT_FOUND'))) throw error;
  }
}
