import { DomainError } from '../../../shared/domain/domain-error.ts';

/** No existe o es de otra persona. Se responde lo mismo, para no revelar qué identificadores existen (FR-11). */
export class TaskNotFoundError extends DomainError {
  readonly code = 'TASK_NOT_FOUND';

  constructor() {
    super('The task does not exist');
  }
}

export class TransitionNotAllowedError extends DomainError {
  readonly code = 'TRANSITION_NOT_ALLOWED';

  constructor() {
    super('The task cannot move to that status from the one it has');
  }
}

/** Alguien cambió la tarea después de que esta persona la abrió: guardar encima borraría ese cambio. */
export class TaskChangedMeanwhileError extends DomainError {
  readonly code = 'TASK_CHANGED_MEANWHILE';

  constructor() {
    super('The task changed since it was read');
  }
}

export class IdempotencyKeyReusedError extends DomainError {
  readonly code = 'IDEMPOTENCY_KEY_REUSED';

  constructor() {
    super('The idempotency key was already used with other content');
  }
}

/** El mismo envío de una tarea que ya se borró. Crearla otra vez traería de vuelta algo que la persona eliminó. */
export class TaskAlreadyDeletedError extends DomainError {
  readonly code = 'TASK_ALREADY_DELETED';

  constructor() {
    super('The task created with this idempotency key was deleted');
  }
}

/** Sin un tope, una sola cuenta agotaría la memoria del worker al pedir su reporte (BR-10). */
export class TaskLimitReachedError extends DomainError {
  readonly code = 'TASK_LIMIT_REACHED';

  constructor() {
    super('The person already has as many tasks as allowed');
  }
}

export type TasksError =
  | TaskLimitReachedError
  | TaskNotFoundError
  | TransitionNotAllowedError
  | TaskChangedMeanwhileError
  | IdempotencyKeyReusedError
  | TaskAlreadyDeletedError;
