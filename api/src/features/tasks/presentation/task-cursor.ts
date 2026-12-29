import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import type { TaskPosition } from '../application/tasks.ports.ts';
import type { SearchText } from '../domain/search-text.ts';
import type { TaskId, TaskStatus } from '../domain/task.ts';

interface TaskFilter {
  readonly status: TaskStatus;
  readonly search?: SearchText | undefined;
}

/** Dónde sigue una lista, y una huella del filtro con el que se pidió. */
interface TaskCursor {
  readonly position: TaskPosition;
  readonly filterMark: string;
}

// La última fecha que JavaScript puede representar.
const MAX_TIME_MS = 8.64e15;
const cursorSchema = z.tuple([z.int().min(0).max(MAX_TIME_MS), z.uuid(), z.string()]);

/** Lo que ocupa el más largo. Un texto mayor no es un cursor nuestro. */
export const CURSOR_MAX_LENGTH = 100;

function markOf({ status, search }: TaskFilter): string {
  return createHash('sha256')
    .update(JSON.stringify([status, search]))
    .digest('base64url')
    .slice(0, 11);
}

/** Para quien usa la API es un texto sin significado: así se puede cambiar por dentro sin romper a nadie. */
export function toTaskCursor({ createdAt, id }: TaskPosition, filter: TaskFilter): string {
  return Buffer.from(JSON.stringify([createdAt.getTime(), id, markOf(filter)])).toString('base64url');
}

export function parseTaskCursor(cursor: string): Parsed<TaskCursor, 'CURSOR_INVALID'> {
  if (cursor.length > CURSOR_MAX_LENGTH) return { ok: false, code: 'CURSOR_INVALID' };
  try {
    const content: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    const [createdAt, id, filterMark] = cursorSchema.parse(content);
    return { ok: true, value: { position: { createdAt: new Date(createdAt), id: id as TaskId }, filterMark } };
  } catch {
    // Da igual en qué parte está mal: no lo hicimos nosotros, y es lo único que hay que responder.
    return { ok: false, code: 'CURSOR_INVALID' };
  }
}

/** Seguir una lista con el filtro de otra saltaría tareas sin que nadie lo note. */
export function isCursorOf({ filterMark }: TaskCursor, filter: TaskFilter): boolean {
  return filterMark === markOf(filter);
}
