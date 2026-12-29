import type { EventRecorder } from '../../../shared/application/event-recorder.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { SearchText } from '../domain/search-text.ts';
import type { TaskSummary } from '../domain/task-summary.ts';
import type { Task, TaskContent, TaskId, TaskStatus } from '../domain/task.ts';

/** Las tareas de la persona que abrió la unidad de trabajo. Las de los demás no se ven desde aquí. */
export interface TaskRepository {
  find(id: TaskId): Promise<Task | undefined>;
  count(): Promise<number>;
  add(task: Task): Promise<void>;
  update(task: Task, now: Date): Promise<void>;
  /** Dice si había algo que borrar. */
  delete(id: TaskId): Promise<boolean>;
}

/** Recuerda qué tarea salió de cada envío, para que repetirlo no la duplique (FR-05). */
export interface IdempotencyKeyRepository {
  find(key: string, content: TaskContent): Promise<{ taskId: TaskId; hasSameContent: boolean } | undefined>;
  add(key: string, task: Task): Promise<void>;
}

export interface TasksStores {
  readonly tasks: TaskRepository;
  readonly idempotencyKeys: IdempotencyKeyRepository;
  readonly events: EventRecorder;
}

export interface TasksUnitOfWork {
  /**
   * Todo lo que se hace dentro se guarda junto o no se guarda. Antes de empezar bloquea a la persona: dos pestañas que
   * cambian algo a la vez pasan de una en una, y la segunda lee lo que dejó la primera (ADR 0003).
   */
  run<Result>(ownerId: UserId, work: (stores: TasksStores) => Promise<Result>): Promise<Result>;
}

/** Un lugar en la lista. La página siguiente empieza justo después. */
export interface TaskPosition {
  readonly createdAt: Date;
  readonly id: TaskId;
}

export interface TaskQuery {
  readonly status: TaskStatus;
  readonly search: SearchText | undefined;
  readonly after: TaskPosition | undefined;
  readonly limit: number;
}

/** Leer no bloquea a nadie, así que no pasa por la unidad de trabajo. */
export interface TaskReader {
  find(ownerId: UserId, id: TaskId): Promise<Task | undefined>;
  /** De la más nueva a la más antigua. */
  list(ownerId: UserId, query: TaskQuery): Promise<Task[]>;
  summarize(ownerId: UserId, search: SearchText | undefined): Promise<TaskSummary>;
}
