import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { privateProblems, privateRoute, userIdOf } from '../../../core/http/private-area.ts';
import { httpProblems, inputProblems, jsonResponse, problemResponses } from '../../../core/http/problem.ts';
import type { ChangeTaskStatus } from '../application/change-task-status.use-case.ts';
import type { CreateTask } from '../application/create-task.use-case.ts';
import type { DeleteTask } from '../application/delete-task.use-case.ts';
import type { EditTask } from '../application/edit-task.use-case.ts';
import type { GetTask } from '../application/get-task.use-case.ts';
import type { ListTasks } from '../application/list-tasks.use-case.ts';
import type { SummarizeTasks } from '../application/summarize-tasks.use-case.ts';
import type { TaskDescription } from '../domain/task-text.ts';
import { tasksProblems } from './tasks.problems.ts';
import {
  changeStatusBody,
  createTaskBody,
  createTaskHeaders,
  editTaskBody,
  listTasksQuery,
  summarizeTasksQuery,
  taskPageResponse,
  taskParams,
  taskResponse,
  taskSummaryResponse,
  toTaskPageResponse,
  toTaskResponse,
  toTaskSummaryResponse,
} from './tasks.schemas.ts';

export interface TasksRoutesOptions {
  readonly createTask: CreateTask;
  readonly listTasks: ListTasks;
  readonly summarizeTasks: SummarizeTasks;
  readonly getTask: GetTask;
  readonly editTask: EditTask;
  readonly changeTaskStatus: ChangeTaskStatus;
  readonly deleteTask: DeleteTask;
}

type Server = Parameters<FastifyPluginAsyncZod>[0];

const common = { tags: ['Tareas'], ...privateRoute };
const { VALIDATION_FAILED } = httpProblems;
const { TASK_NOT_FOUND, TRANSITION_NOT_ALLOWED, TASK_CHANGED_MEANWHILE } = tasksProblems;
const { IDEMPOTENCY_KEY_REUSED, TASK_ALREADY_DELETED, TASK_LIMIT_REACHED } = tasksProblems;

const NO_DESCRIPTION = '' as TaskDescription;

export const tasksRoutes: FastifyPluginAsyncZod<TasksRoutesOptions> = async (server, options) => {
  addCreateTask(server, options);
  addListTasks(server, options);
  addSummarizeTasks(server, options);
  addGetTask(server, options);
  addEditTask(server, options);
  addChangeTaskStatus(server, options);
  addDeleteTask(server, options);
};

function addCreateTask(server: Server, { createTask }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'createTask',
    summary: 'Crear una tarea pendiente',
    headers: createTaskHeaders,
    body: createTaskBody,
    response: {
      201: jsonResponse('La tarea quedó creada', taskResponse),
      200: jsonResponse('Este mismo envío ya la había creado antes', taskResponse),
      ...problemResponses({
        ...inputProblems,
        IDEMPOTENCY_KEY_REUSED,
        TASK_ALREADY_DELETED,
        TASK_LIMIT_REACHED,
        ...privateProblems,
      }),
    },
  };
  server.post('/tasks', { schema }, async (request, reply) => {
    const { title, description = NO_DESCRIPTION } = request.body;
    const { task, isNew } = await createTask.execute({
      ownerId: userIdOf(request),
      content: { title, description },
      idempotencyKey: request.headers['idempotency-key'],
    });
    return reply.code(isNew ? 201 : 200).send(toTaskResponse(task));
  });
}

function addListTasks(server: Server, { listTasks }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'listTasks',
    summary: 'Ver las tareas de un estado, por páginas',
    querystring: listTasksQuery,
    response: {
      200: jsonResponse('Una página', taskPageResponse),
      ...problemResponses({ VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.get('/tasks', { schema }, async (request) => {
    const { status, search, cursor, limit } = request.query;
    const query = { status, search, after: cursor?.position, limit };
    return toTaskPageResponse(await listTasks.execute(userIdOf(request), query), query);
  });
}

function addSummarizeTasks(server: Server, { summarizeTasks }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'summarizeTasks',
    summary: 'Contar las tareas y promediar cuánto tarda en completarse una',
    querystring: summarizeTasksQuery,
    response: {
      200: jsonResponse('Las cuentas de todas las tareas, o de las que coinciden con la búsqueda', taskSummaryResponse),
      ...problemResponses({ VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.get('/tasks/summary', { schema }, async (request) =>
    toTaskSummaryResponse(await summarizeTasks.execute(userIdOf(request), request.query.search)),
  );
}

function addGetTask(server: Server, { getTask }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'getTask',
    summary: 'Ver una tarea',
    params: taskParams,
    response: {
      200: jsonResponse('La tarea', taskResponse),
      ...problemResponses({ TASK_NOT_FOUND, VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.get('/tasks/:id', { schema }, async (request) =>
    toTaskResponse(await getTask.execute(userIdOf(request), request.params.id)),
  );
}

function addEditTask(server: Server, { editTask }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'editTask',
    summary: 'Cambiar el texto, si nadie lo cambió mientras tanto',
    params: taskParams,
    body: editTaskBody,
    response: {
      200: jsonResponse('Cómo quedó la tarea', taskResponse),
      ...problemResponses({ ...inputProblems, TASK_NOT_FOUND, TASK_CHANGED_MEANWHILE, ...privateProblems }),
    },
  };
  server.patch('/tasks/:id', { schema }, async (request) => {
    const { version, title, description } = request.body;
    const { id } = request.params;
    return toTaskResponse(await editTask.execute({ ownerId: userIdOf(request), id, version, title, description }));
  });
}

function addChangeTaskStatus(server: Server, { changeTaskStatus }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'changeTaskStatus',
    summary: 'Empezar, devolver a pendientes, completar o reabrir',
    params: taskParams,
    body: changeStatusBody,
    response: {
      200: jsonResponse('Cómo quedó la tarea', taskResponse),
      ...problemResponses({ ...inputProblems, TASK_NOT_FOUND, TRANSITION_NOT_ALLOWED, ...privateProblems }),
    },
  };
  server.put('/tasks/:id/status', { schema }, async (request) => {
    const { id } = request.params;
    const { status } = request.body;
    return toTaskResponse(await changeTaskStatus.execute({ ownerId: userIdOf(request), id, status }));
  });
}

function addDeleteTask(server: Server, { deleteTask }: TasksRoutesOptions): void {
  const schema = {
    ...common,
    operationId: 'deleteTask',
    summary: 'Eliminar una tarea para siempre',
    params: taskParams,
    response: {
      204: z.undefined().meta({ description: 'La tarea ya no existe' }),
      ...problemResponses({ TASK_NOT_FOUND, VALIDATION_FAILED, ...privateProblems }),
    },
  };
  server.delete('/tasks/:id', { schema }, async (request, reply) => {
    await deleteTask.execute(userIdOf(request), request.params.id);
    return reply.code(204).send();
  });
}
