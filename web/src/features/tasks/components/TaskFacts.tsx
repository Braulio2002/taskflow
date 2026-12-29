import { formatDuration } from '../../../shared/time/format-duration.ts';
import { formatMoment } from '../../../shared/time/format-moment.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { elapsedMs } from '../model/task-time.ts';
import type { Task } from '../types/task.ts';
import './TaskFacts.css';

const { facts, row } = tasksTexts;

interface Props {
  readonly task: Task;
  readonly averageMs: number | undefined;
  readonly now: Date;
}

/** Las fechas de una tarea y cuánto espera, lleva o tardó, frente al promedio de la persona. */
export function TaskFacts({ task, averageMs, now }: Props) {
  return (
    <dl className="task-facts">
      <Fact name={facts.created} value={formatMoment(task.createdAt, now)} />
      {task.status === 'in_progress' && <Fact name={facts.started} value={formatMoment(task.startedAt, now)} />}
      {task.status === 'completed' && <Fact name={facts.completed} value={formatMoment(task.completedAt, now)} />}
      <Fact name={row.times[task.status]} value={formatDuration(elapsedMs(task, now))} />
      {averageMs !== undefined && <Fact name={facts.average} value={formatDuration(averageMs)} />}
    </dl>
  );
}

function Fact({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div className="task-facts__item">
      <dt className="task-facts__name">{name}</dt>
      <dd className="task-facts__value">{value}</dd>
    </div>
  );
}
