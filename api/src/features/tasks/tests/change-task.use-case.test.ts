import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '../domain/task.ts';
import { TaskChangedMeanwhileError, TaskNotFoundError, TransitionNotAllowedError } from '../domain/tasks.errors.ts';
import { TasksHarness, unknownId } from './support/tasks-harness.ts';

let harness: TasksHarness;
let task: Task;
beforeEach(async () => {
  harness = new TasksHarness();
  ({ task } = await harness.create('Llamar', { description: 'Antes de las 5' }));
  harness.store.events = [];
  harness.advance(1500);
});

describe('EditTask', () => {
  it('FR-09 changes only what was sent, and tells the worker the new title', async () => {
    const edited = await harness.edit(task, { title: 'Escribir' });
    expect(edited).toEqual({ ...task, title: 'Escribir', version: 2 });
    expect(harness.store.tasks.get(task.id)).toEqual(edited);
    expect(harness.store.events).toMatchObject([{ type: 'task.edited', data: { task: { title: 'Escribir' } } }]);
  });

  it('BR-06 changing only the description does not concern the worker', async () => {
    const edited = await harness.edit(task, { description: 'Mañana' });
    expect(edited).toMatchObject({ title: 'Llamar', description: 'Mañana', version: 2 });
    expect(harness.eventTypes).toEqual([]);
  });

  it('FR-09 does not overwrite what another tab saved meanwhile', async () => {
    const saved = await harness.edit(task, { title: 'Escribir' });
    await expect(harness.edit(task, { title: 'Visitar' })).rejects.toThrow(TaskChangedMeanwhileError);
    expect(harness.store.tasks.get(task.id)).toEqual(saved);
  });

  it('FR-09 repeating an edition that did arrive is not a conflict', async () => {
    const edited = await harness.edit(task, { title: 'Escribir' });
    expect(await harness.edit(task, { title: 'Escribir' })).toEqual(edited);
    expect(harness.eventTypes).toEqual(['task.edited']);
  });

  it('FR-11 fails if the task does not exist', async () => {
    await expect(harness.edit({ id: unknownId, version: 1 }, { title: 'x' })).rejects.toThrow(TaskNotFoundError);
  });
});

describe('ChangeTaskStatus', () => {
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

describe('DeleteTask', () => {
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
