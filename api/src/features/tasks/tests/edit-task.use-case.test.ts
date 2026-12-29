import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '../domain/task.ts';
import { TaskChangedMeanwhileError, TaskNotFoundError } from '../domain/tasks.errors.ts';
import { harnessWithTask, unknownId, type TasksHarness } from './support/tasks-harness.ts';

describe('EditTask', () => {
  let harness: TasksHarness;
  let task: Task;
  beforeEach(async () => {
    ({ harness, task } = await harnessWithTask());
  });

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
