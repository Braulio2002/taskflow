import type { Clock } from '../../../shared/application/clock.ts';
import type { IdGenerator } from '../../../shared/application/id-generator.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import { createTask, type Task, type TaskContent, type TaskId } from '../domain/task.ts';
import { IdempotencyKeyReusedError, TaskAlreadyDeletedError, TaskLimitReachedError } from '../domain/tasks.errors.ts';
import { taskSaved } from './task-events.ts';
import type { TasksStores, TasksUnitOfWork } from './tasks.ports.ts';

export interface CreateTaskCommand {
  readonly ownerId: UserId;
  readonly content: TaskContent;
  /** La misma en cada reintento de un envío. Sin ella, cada envío crea una tarea. */
  readonly idempotencyKey: string | undefined;
}

export interface CreatedTask {
  readonly task: Task;
  /** `false` si este envío ya la había creado antes. */
  readonly isNew: boolean;
}

interface Dependencies {
  readonly unitOfWork: TasksUnitOfWork;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly tasksPerPerson: number;
}

/** FR-05: crea una tarea pendiente. Repetir el mismo envío devuelve la que ya existe. */
export class CreateTask {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async execute({ ownerId, content, idempotencyKey }: CreateTaskCommand): Promise<CreatedTask> {
    const { unitOfWork, clock, ids, tasksPerPerson } = this.#deps;
    return unitOfWork.run(ownerId, async (stores) => {
      const previous = idempotencyKey && (await this.#findPrevious(stores, idempotencyKey, content));
      if (previous) return { task: previous, isNew: false };
      if ((await stores.tasks.count()) >= tasksPerPerson) throw new TaskLimitReachedError();

      const task = createTask(ids.next() as TaskId, content, clock.now());
      await stores.tasks.add(task);
      if (idempotencyKey) await stores.idempotencyKeys.add(idempotencyKey, task);
      await stores.events.record(taskSaved('task.created', task, task.createdAt));
      return { task, isNew: true };
    });
  }

  async #findPrevious(stores: TasksStores, key: string, content: TaskContent): Promise<Task | undefined> {
    const used = await stores.idempotencyKeys.find(key, content);
    if (used === undefined) return undefined;
    if (!used.hasSameContent) throw new IdempotencyKeyReusedError();
    const task = await stores.tasks.find(used.taskId);
    if (task === undefined) throw new TaskAlreadyDeletedError();
    return task;
  }
}
