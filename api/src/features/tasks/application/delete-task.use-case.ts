import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { TaskId } from '../domain/task.ts';
import { TaskNotFoundError } from '../domain/tasks.errors.ts';
import { taskDeleted } from './task-events.ts';
import type { TasksUnitOfWork } from './tasks.ports.ts';

interface Dependencies {
  readonly unitOfWork: TasksUnitOfWork;
  readonly clock: Clock;
}

/** FR-10: borra la fila de verdad. El worker la quita de su copia y deja de contar en los reportes siguientes. */
export class DeleteTask {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute(ownerId: UserId, id: TaskId): Promise<void> {
    const { unitOfWork, clock } = this.#deps;
    await unitOfWork.run(ownerId, async ({ tasks, events }) => {
      if (!(await tasks.delete(id))) throw new TaskNotFoundError();
      await events.record(taskDeleted(id, clock.now()));
    });
  }
}
