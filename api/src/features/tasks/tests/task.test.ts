import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTask, moveTask, rewriteTask, TASK_STATUSES, type Task, type TaskId } from '../domain/task.ts';
import { TransitionNotAllowedError } from '../domain/tasks.errors.ts';
import { contentOf } from './support/tasks-harness.ts';

const createdAt = new Date('2026-12-29T14:00:00.000Z');
const later = (milliseconds: number): Date => new Date(createdAt.getTime() + milliseconds);

const pending = createTask('task-1' as TaskId, contentOf('Preparar la propuesta', 'Con precios'), createdAt);
const inProgress = moveTask(pending, 'in_progress', later(10));
const completed = moveTask(inProgress, 'completed', later(20));
const byStatus = { pending, in_progress: inProgress, completed };

describe('createTask', () => {
  it('FR-05 starts pending, without dates of progress', () => {
    expect(pending).toEqual({
      id: 'task-1',
      title: 'Preparar la propuesta',
      description: 'Con precios',
      createdAt,
      version: 1,
      status: 'pending',
      startedAt: null,
      completedAt: null,
    });
  });
});

describe('moveTask', () => {
  it.each([
    ['pending', 'in_progress', later(99), null],
    ['in_progress', 'pending', null, null],
    ['in_progress', 'completed', later(10), later(99)],
    ['completed', 'in_progress', later(10), null],
  ] as const)('BR-01 BR-02 goes from %s to %s and updates its dates', (from, to, startedAt, completedAt) => {
    const task = byStatus[from];
    expect(moveTask(task, to, later(99))).toEqual({
      ...task,
      status: to,
      startedAt,
      completedAt,
      version: task.version + 1,
    });
  });

  it.each([
    ['pending', 'completed'],
    ['completed', 'pending'],
  ] as const)('BR-01 does not go from %s to %s', (from, to) => {
    expect(() => moveTask(byStatus[from], to, later(99))).toThrow(TransitionNotAllowedError);
  });

  it.each(TASK_STATUSES)('FR-08 asking for %s when it already is returns the same task', (status) => {
    expect(moveTask(byStatus[status], status, later(99))).toBe(byStatus[status]);
  });

  it('BR-09 dates never go back, even if the clock of the server does', () => {
    const anyInstant = fc.date({ min: later(-86_400_000), max: later(86_400_000), noInvalidDate: true });
    const anySteps = fc.array(fc.tuple(fc.constantFrom(...TASK_STATUSES), anyInstant), { maxLength: 12 });
    fc.assert(
      fc.property(anySteps, (steps) => {
        const task = steps.reduce(walk, pending);
        const dates = [task.createdAt, task.startedAt, task.completedAt].filter((date) => date !== null);
        expect(dates).toEqual([...dates].sort((a, b) => a.getTime() - b.getTime()));
      }),
    );
  });
});

/** Un paso cualquiera: si no está permitido, la tarea se queda como estaba. */
function walk(task: Task, [status, now]: [Task['status'], Date]): Task {
  try {
    return moveTask(task, status, now);
  } catch (error) {
    if (error instanceof TransitionNotAllowedError) return task;
    throw error;
  }
}

describe('rewriteTask', () => {
  it('FR-09 changes the text and nothing else', () => {
    const rewritten = rewriteTask(completed, contentOf('Otra cosa', 'Con precios'));
    expect(rewritten).toEqual({ ...completed, title: 'Otra cosa', version: completed.version + 1 });
  });

  it('FR-09 the same text returns the same task', () => {
    expect(rewriteTask(completed, contentOf('Preparar la propuesta', 'Con precios'))).toBe(completed);
  });
});
