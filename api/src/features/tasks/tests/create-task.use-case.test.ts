import { beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyKeyReusedError, TaskAlreadyDeletedError, TaskLimitReachedError } from '../domain/tasks.errors.ts';
import { TASKS_PER_PERSON, TasksHarness } from './support/tasks-harness.ts';

const idempotencyKey = 'one-click';

let harness: TasksHarness;
beforeEach(() => {
  harness = new TasksHarness();
});

describe('CreateTask with as many tasks as one person can have', () => {
  beforeEach(async () => {
    for (let count = 1; count < TASKS_PER_PERSON; count += 1) await harness.create();
    await harness.create('La última', { idempotencyKey });
  });

  it('BR-10 does not create another one', async () => {
    await expect(harness.create('Una más')).rejects.toThrow(TaskLimitReachedError);
    expect(harness.store.tasks.size).toBe(TASKS_PER_PERSON);
    expect(harness.eventTypes).toHaveLength(TASKS_PER_PERSON);
  });

  it('BR-10 repeating the request of the last one still returns it', async () => {
    const { task, isNew } = await harness.create('La última', { idempotencyKey });
    expect([task.title, isNew]).toEqual(['La última', false]);
  });

  it('BR-10 deleting one makes room for another', async () => {
    const [first] = harness.store.tasks.values();
    if (first) await harness.delete(first.id);
    await expect(harness.create('Una más')).resolves.toMatchObject({ isNew: true });
  });
});

describe('CreateTask', () => {
  it('FR-05 saves the task as pending', async () => {
    const { task, isNew } = await harness.create('Llamar al proveedor', { description: 'Antes de las 5' });
    expect(isNew).toBe(true);
    expect(task).toMatchObject({ title: 'Llamar al proveedor', description: 'Antes de las 5', status: 'pending' });
    expect(harness.store.tasks.get(task.id)).toEqual(task);
  });

  it('FR-12 BR-06 tells the worker how the task is, without its description', async () => {
    const { task } = await harness.create('Llamar al proveedor', { description: 'Antes de las 5' });
    expect(harness.store.events).toEqual([
      {
        type: 'task.created',
        taskId: task.id,
        occurredAt: harness.now,
        data: {
          task: {
            id: task.id,
            title: 'Llamar al proveedor',
            status: 'pending',
            createdAt: '2026-12-29T14:00:00.000Z',
            completedAt: null,
          },
        },
      },
    ]);
  });
});

describe('CreateTask with a key to repeat the request', () => {
  it('FR-05 repeating the same request returns the task it created', async () => {
    const first = await harness.create('Llamar', { idempotencyKey });
    const moved = await harness.move(first.task.id, 'in_progress');
    expect(await harness.create('Llamar', { idempotencyKey })).toEqual({ task: moved, isNew: false });
    expect(harness.store.tasks.size).toBe(1);
  });

  it('FR-05 without a key, two equal requests are two tasks', async () => {
    await harness.create('Llamar');
    await harness.create('Llamar');
    expect(harness.store.tasks.size).toBe(2);
  });

  it('FR-05 rejects a key that was used with another text', async () => {
    await harness.create('Llamar', { idempotencyKey });
    await expect(harness.create('Escribir', { idempotencyKey })).rejects.toThrow(IdempotencyKeyReusedError);
    await expect(harness.create('Llamar', { idempotencyKey, description: 'x' })).rejects.toThrow(
      IdempotencyKeyReusedError,
    );
    expect(harness.store.tasks.size).toBe(1);
  });

  it('FR-05 does not bring back a task that was deleted', async () => {
    const { task } = await harness.create('Llamar', { idempotencyKey });
    await harness.delete(task.id);
    await expect(harness.create('Llamar', { idempotencyKey })).rejects.toThrow(TaskAlreadyDeletedError);
    expect(harness.store.tasks.size).toBe(0);
  });
});
