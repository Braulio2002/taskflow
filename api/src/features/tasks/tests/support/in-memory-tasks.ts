import type { NewEvent } from '../../../../shared/application/event-recorder.ts';
import type { UserId } from '../../../../shared/domain/user-id.ts';
import type { TasksStores, TasksUnitOfWork } from '../../application/tasks.ports.ts';
import type { Task, TaskContent } from '../../domain/task.ts';

/** Las tablas de tareas de una persona en memoria, con la misma regla que la base: todo o nada. */
export class InMemoryTasks implements TasksUnitOfWork {
  tasks = new Map<string, Task>();
  usedKeys = new Map<string, TaskContent & Pick<Task, 'id'>>();
  events: NewEvent[] = [];

  async run<Result>(_ownerId: UserId, work: (stores: TasksStores) => Promise<Result>): Promise<Result> {
    const tasks = new Map(this.tasks);
    const usedKeys = new Map(this.usedKeys);
    const events = [...this.events];
    try {
      return await work(this.#stores());
    } catch (error) {
      Object.assign(this, { tasks, usedKeys, events });
      throw error;
    }
  }

  #stores(): TasksStores {
    return {
      tasks: {
        find: async (id) => Promise.resolve(this.tasks.get(id)),
        count: async () => Promise.resolve(this.tasks.size),
        add: async (task) => {
          await Promise.resolve(this.tasks.set(task.id, task));
        },
        update: async (task) => {
          await Promise.resolve(this.tasks.set(task.id, task));
        },
        delete: async (id) => Promise.resolve(this.tasks.delete(id)),
      },
      idempotencyKeys: {
        find: async (key, { title, description }) => {
          const used = this.usedKeys.get(key);
          const hasSameContent = used?.title === title && used.description === description;
          return Promise.resolve(used && { taskId: used.id, hasSameContent });
        },
        add: async (key, { id, title, description }) => {
          await Promise.resolve(this.usedKeys.set(key, { id, title, description }));
        },
      },
      events: {
        record: async (event) => Promise.resolve(this.events.push(event)),
      },
    };
  }
}
