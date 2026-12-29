import type { UserId } from '../../../../shared/domain/user-id.ts';
import { ChangeTaskStatus } from '../../application/change-task-status.use-case.ts';
import { CreateTask } from '../../application/create-task.use-case.ts';
import { DeleteTask } from '../../application/delete-task.use-case.ts';
import { EditTask, type EditTaskCommand } from '../../application/edit-task.use-case.ts';
import type { TaskDescription, TaskTitle } from '../../domain/task-text.ts';
import type { Task, TaskContent, TaskId, TaskStatus } from '../../domain/task.ts';
import { InMemoryTasks } from './in-memory-tasks.ts';

const ownerId = 'user-1' as UserId;
export const unknownId = 'nobody-has-it' as TaskId;
export const TASKS_PER_PERSON = 3;

export function contentOf(title: string, description = ''): TaskContent {
  return { title: title as TaskTitle, description: description as TaskDescription };
}

/** Los casos de uso que cambian tareas, con todo lo externo en memoria y un reloj que avanza solo cuando se le pide. */
export class TasksHarness {
  readonly store = new InMemoryTasks();
  readonly #createTask: CreateTask;
  readonly #editTask: EditTask;
  readonly #changeTaskStatus: ChangeTaskStatus;
  readonly #deleteTask: DeleteTask;
  #created = 0;
  now = new Date('2026-12-29T14:00:00.000Z');

  constructor() {
    const clock = { now: () => this.now };
    const ids = {
      next: () => {
        this.#created += 1;
        return `task-${String(this.#created)}`;
      },
    };
    const shared = { unitOfWork: this.store, clock };
    this.#createTask = new CreateTask({ ...shared, ids, tasksPerPerson: TASKS_PER_PERSON });
    this.#editTask = new EditTask(shared);
    this.#changeTaskStatus = new ChangeTaskStatus(shared);
    this.#deleteTask = new DeleteTask(shared);
  }

  get eventTypes(): string[] {
    return this.store.events.map(({ type }) => type);
  }

  advance(milliseconds: number): void {
    this.now = new Date(this.now.getTime() + milliseconds);
  }

  async create(
    title = 'Preparar la propuesta',
    { description = '', idempotencyKey }: { description?: string; idempotencyKey?: string } = {},
  ): Promise<{ task: Task; isNew: boolean }> {
    return this.#createTask.execute({ ownerId, content: contentOf(title, description), idempotencyKey });
  }

  async edit(
    { id, version }: Pick<Task, 'id' | 'version'>,
    change: { title?: string; description?: string },
  ): Promise<Task> {
    const command: EditTaskCommand = {
      ownerId,
      id,
      version,
      title: change.title as TaskTitle | undefined,
      description: change.description as TaskDescription | undefined,
    };
    return this.#editTask.execute(command);
  }

  async move(id: TaskId, status: TaskStatus): Promise<Task> {
    return this.#changeTaskStatus.execute({ ownerId, id, status });
  }

  async delete(id: TaskId): Promise<void> {
    return this.#deleteTask.execute(ownerId, id);
  }
}

/** Una tarea creada hace un momento, sin su evento: lo que quede registrado después es del cambio que se prueba. */
export async function harnessWithTask(): Promise<{ harness: TasksHarness; task: Task }> {
  const harness = new TasksHarness();
  const { task } = await harness.create('Llamar', { description: 'Antes de las 5' });
  harness.store.events = [];
  harness.advance(1500);
  return { harness, task };
}
