import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Task, TaskId } from '../domain/task.ts';
import { TaskNotFoundError } from '../domain/tasks.errors.ts';
import type { TaskReader } from './tasks.ports.ts';

/** FR-07 y FR-11: una tarea propia, o la misma respuesta para la ajena y la que no existe. */
export class GetTask {
  readonly #reader: TaskReader;

  constructor(reader: TaskReader) {
    this.#reader = reader;
  }

  async execute(ownerId: UserId, id: TaskId): Promise<Task> {
    const task = await this.#reader.find(ownerId, id);
    if (task === undefined) throw new TaskNotFoundError();
    return task;
  }
}
