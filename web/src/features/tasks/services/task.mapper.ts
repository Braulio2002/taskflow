import type { TaskAnswer, TaskPageAnswer, TaskSummaryAnswer } from '../schemas/task-answers.schema.ts';
import type { Task, TaskPage, TaskSummary } from '../types/task.ts';

const MS_PER_SECOND = 1000;

export function toTask(answer: TaskAnswer): Task {
  const { id, title, description, version } = answer;
  const base = { id, title, description, version, createdAt: new Date(answer.createdAt) };
  switch (answer.status) {
    case 'pending':
      return { ...base, status: answer.status };
    case 'in_progress':
      return { ...base, status: answer.status, startedAt: new Date(answer.startedAt) };
    case 'completed':
      return { ...base, status: answer.status, completedAt: new Date(answer.completedAt) };
  }
}

export function toTaskPage({ items, nextCursor }: TaskPageAnswer): TaskPage {
  return { tasks: items.map(toTask), nextCursor };
}

export function toTaskSummary(answer: TaskSummaryAnswer): TaskSummary {
  const { total, pending, inProgress, completed, averageResolutionSeconds } = answer;
  return {
    total,
    counts: { pending, in_progress: inProgress, completed },
    averageMs: averageResolutionSeconds === null ? undefined : averageResolutionSeconds * MS_PER_SECOND,
  };
}
