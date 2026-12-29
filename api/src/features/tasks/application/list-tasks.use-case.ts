import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Task } from '../domain/task.ts';
import type { TaskPosition, TaskQuery, TaskReader } from './tasks.ports.ts';

export interface TaskPage {
  readonly tasks: readonly Task[];
  /** Desde dónde sigue la página siguiente, si la hay. */
  readonly next: TaskPosition | undefined;
}

/** FR-06: las tareas de un estado, por páginas. */
export class ListTasks {
  readonly #reader: TaskReader;

  constructor(reader: TaskReader) {
    this.#reader = reader;
  }

  async execute(ownerId: UserId, query: TaskQuery): Promise<TaskPage> {
    // Se pide una de más: si llega, hay otra página. Así no hace falta contar todas.
    const found = await this.#reader.list(ownerId, { ...query, limit: query.limit + 1 });
    const tasks = found.slice(0, query.limit);
    return { tasks, next: found.length > query.limit ? tasks.at(-1) : undefined };
  }
}
