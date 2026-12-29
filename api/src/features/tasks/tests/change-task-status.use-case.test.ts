import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '../domain/task.ts';
import { TaskNotFoundError, TransitionNotAllowedError } from '../domain/tasks.errors.ts';
import { harnessWithTask, unknownId, type TasksHarness } from './support/tasks-harness.ts';

describe('ChangeTaskStatus', () => {
  let harness: TasksHarness;
  let task: Task;
  beforeEach(async () => {
    ({ harness, task } = await harnessWithTask());
  });

  it('FR-08 saves the new status and tells the worker when it was completed', async () => {
    await harness.move(task.id, 'in_progress');
    harness.advance(1000);
    const completed = await harness.move(task.id, 'completed');
    expect(harness.store.tasks.get(task.id)).toEqual(completed);
    expect(harness.eventTypes).toEqual(['task.status-changed', 'task.status-changed']);
    expect(harness.store.events.at(-1)).toMatchObject({
      occurredAt: harness.now,
      data: { task: { status: 'completed', completedAt: '2026-12-29T14:00:02.500Z' } },
    });
  });

  it('FR-08 asking for the status it has changes nothing and tells nobody', async () => {
    expect(await harness.move(task.id, 'pending')).toEqual(task);
    expect(harness.eventTypes).toEqual([]);
  });

  it('BR-01 rejects a step that is not allowed', async () => {
    await expect(harness.move(task.id, 'completed')).rejects.toThrow(TransitionNotAllowedError);
    expect(harness.eventTypes).toEqual([]);
  });

  it('FR-11 fails if the task does not exist', async () => {
    await expect(harness.move(unknownId, 'in_progress')).rejects.toThrow(TaskNotFoundError);
  });
});
