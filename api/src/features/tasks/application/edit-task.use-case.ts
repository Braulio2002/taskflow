import type { Clock } from '../../../shared/application/clock.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { rewriteTask, type Task, type TaskContent, type TaskId } from '../domain/task.ts';
import { TaskChangedMeanwhileError, TaskNotFoundError } from '../domain/tasks.errors.ts';
import { taskSaved } from './task-events.ts';
import type { TasksUnitOfWork } from './tasks.ports.ts';

export interface EditTaskCommand {
  readonly ownerId: UserId;
  readonly id: TaskId;
  /** La que tenía la tarea cuando la persona la abrió para editarla. */
  readonly version: number;
  readonly title: TaskContent['title'] | undefined;
  readonly description: TaskContent['description'] | undefined;
}

interface Dependencies {
  readonly unitOfWork: TasksUnitOfWork;
  readonly clock: Clock;
}

/** FR-09: cambia el texto sin pisar lo que otra pestaña haya guardado mientras tanto. */
export class EditTask {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ ownerId, id, version, title, description }: EditTaskCommand): Promise<Task> {
    const { unitOfWork, clock } = this.#deps;
    return unitOfWork.run(ownerId, async ({ tasks, events }) => {
      const task = await tasks.find(id);
      if (task === undefined) throw new TaskNotFoundError();

      const edited = rewriteTask(task, {
        title: title ?? task.title,
        description: description ?? task.description,
      });
      // Va antes de mirar la versión: si el texto ya es este, es el reintento de un guardado que sí llegó.
      if (edited === task) return task;
      if (task.version !== version) throw new TaskChangedMeanwhileError();

      const now = clock.now();
      await tasks.update(edited, now);
      // El reporte no usa la descripción: cambiar solo eso no gasta un número ni avisa al worker (BR-06).
      if (edited.title !== task.title) await events.record(taskSaved('task.edited', edited, now));
      return edited;
    });
  }
}
