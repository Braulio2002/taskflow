import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { moveTask, type Task, type TaskId, type TaskStatus } from '../domain/task.ts';
import { TaskNotFoundError } from '../domain/tasks.errors.ts';
import { taskSaved } from './task-events.ts';
import type { TasksUnitOfWork } from './tasks.ports.ts';

export interface ChangeTaskStatusCommand {
  readonly ownerId: UserId;
  readonly id: TaskId;
  readonly status: TaskStatus;
}

interface Dependencies {
  readonly unitOfWork: TasksUnitOfWork;
  readonly clock: Clock;
}

/** FR-08: empezar, volver a pendientes, completar o reabrir. */
export class ChangeTaskStatus {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ ownerId, id, status }: ChangeTaskStatusCommand): Promise<Task> {
    const { unitOfWork, clock } = this.#deps;
    return unitOfWork.run(ownerId, async ({ tasks, events }) => {
      const task = await tasks.find(id);
      if (task === undefined) throw new TaskNotFoundError();

      const now = clock.now();
      const moved = moveTask(task, status, now);
      if (moved === task) return task;
      await tasks.update(moved, now);
      await events.record(taskSaved('task.status-changed', moved, now));
      return moved;
    });
  }
}
