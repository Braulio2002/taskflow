import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '../domain/task.ts';
import { TaskNotFoundError } from '../domain/tasks.errors.ts';
import { harnessWithTask, unknownId, type TasksHarness } from './support/tasks-harness.ts';

describe('DeleteTask', () => {
  let harness: TasksHarness;
  let task: Task;
  beforeEach(async () => {
    ({ harness, task } = await harnessWithTask());
  });

  it('FR-10 removes the task and tells the worker which one it was', async () => {
    await harness.delete(task.id);
    expect(harness.store.tasks.size).toBe(0);
    expect(harness.store.events).toEqual([
      { type: 'task.deleted', taskId: task.id, data: { taskId: task.id }, occurredAt: harness.now },
    ]);
  });

  it('FR-11 fails if the task does not exist, and tells nobody', async () => {
    await expect(harness.delete(unknownId)).rejects.toThrow(TaskNotFoundError);
    expect(harness.eventTypes).toEqual([]);
  });
});
