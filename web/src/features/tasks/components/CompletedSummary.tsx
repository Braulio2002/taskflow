import { tasksTexts } from '../constants/tasks.texts.ts';
import { progressPercent } from '../model/task-time.ts';
import type { TaskSummary } from '../types/task.ts';
import './CompletedSummary.css';
import { ProgressRing } from './ProgressRing.tsx';

/** Cuántas tareas se completaron, de todas las que hay. */
export function CompletedSummary({ summary: { total, counts } }: { readonly summary: TaskSummary }) {
  return (
    <div className="completed-summary">
      <ProgressRing percent={progressPercent(counts.completed, total)} size={58} thickness={8} />
      <p className="completed-summary__text">{tasksTexts.progress(counts.completed, total)}</p>
    </div>
  );
}
