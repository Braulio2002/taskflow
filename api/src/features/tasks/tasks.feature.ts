import type { FastifyInstance } from 'fastify';
import type { Database } from '../../core/database/database.ts';
import type { Clock } from '../../shared/application/clock.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';
import type { UserId } from '../../shared/domain/user-id.ts';
import { ChangeTaskStatus } from './application/change-task-status.use-case.ts';
import { CreateTask } from './application/create-task.use-case.ts';
import { DeleteTask } from './application/delete-task.use-case.ts';
import { EditTask } from './application/edit-task.use-case.ts';
import { GetTask } from './application/get-task.use-case.ts';
import { ListTasks } from './application/list-tasks.use-case.ts';
import { SummarizeTasks } from './application/summarize-tasks.use-case.ts';
import { countTasks } from './infrastructure/count-tasks.ts';
import { KyselyTaskReader } from './infrastructure/kysely-task.reader.ts';
import { KyselyTasksUnitOfWork } from './infrastructure/kysely-tasks-unit-of-work.ts';
import type { TasksTables } from './infrastructure/tasks.tables.ts';
import { tasksRoutes } from './presentation/tasks.routes.ts';

export interface TasksFeatureOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly tasksPerPerson: number;
}

/** Los casos de uso que crean y avanzan tareas, para las rutas y para las tareas que se ejecutan a mano. */
export function createTaskWriting({ database, clock, ids, tasksPerPerson }: TasksFeatureOptions) {
  const unitOfWork = new KyselyTasksUnitOfWork(database, ids);
  return {
    unitOfWork,
    createTask: new CreateTask({ unitOfWork, clock, ids, tasksPerPerson }),
    changeTaskStatus: new ChangeTaskStatus({ unitOfWork, clock }),
  };
}

export function countTasksOf(database: Database, ownerId: UserId): Promise<number> {
  return countTasks(database.$extendTables<TasksTables>(), ownerId);
}

/** Conecta las piezas de la feature. Se registra dentro de la zona privada, que ya sabe quién es la persona. */
export async function registerTasks(privateArea: FastifyInstance, options: TasksFeatureOptions): Promise<void> {
  const { database, clock } = options;
  const { unitOfWork, createTask, changeTaskStatus } = createTaskWriting(options);
  const reader = new KyselyTaskReader(database.$extendTables<TasksTables>());

  await privateArea.register(tasksRoutes, {
    prefix: '/api/v1',
    createTask,
    listTasks: new ListTasks(reader),
    summarizeTasks: new SummarizeTasks(reader),
    getTask: new GetTask(reader),
    editTask: new EditTask({ unitOfWork, clock }),
    changeTaskStatus,
    deleteTask: new DeleteTask({ unitOfWork, clock }),
  });
}
