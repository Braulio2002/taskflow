import type { ProblemDefinition } from '../../../core/http/problem.ts';
import type { TasksError } from '../domain/tasks.errors.ts';

/** Con qué responde cada error de esta feature. Si se agrega uno y falta aquí, no compila. */
export const tasksProblems = {
  TASK_NOT_FOUND: { status: 404, title: 'The task does not exist' },
  TRANSITION_NOT_ALLOWED: { status: 409, title: 'The task cannot move to that status from the one it has' },
  TASK_CHANGED_MEANWHILE: { status: 409, title: 'The task changed since it was read' },
  TASK_ALREADY_DELETED: { status: 409, title: 'The task that this request created was deleted' },
  TASK_LIMIT_REACHED: { status: 409, title: 'The person already has as many tasks as allowed' },
  IDEMPOTENCY_KEY_REUSED: { status: 422, title: 'The idempotency key was already used with other content' },
} as const satisfies Record<TasksError['code'], ProblemDefinition>;
