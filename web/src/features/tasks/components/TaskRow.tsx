import { Link } from 'react-router';
import { CheckIcon, Ring, SpinnerIcon } from '../../../shared/components/ui/index.ts';
import { formatDuration } from '../../../shared/time/format-duration.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useStatusChange } from '../hooks/useStatusChange.ts';
import { NEXT_STATUS } from '../model/task-status.ts';
import { elapsedMs, progressPercent } from '../model/task-time.ts';
import type { Task } from '../types/task.ts';
import './TaskRow.css';

const { actions, saving, times } = tasksTexts.row;

const CLASS_NAMES = {
  in_progress: 'task-row task-row--in-progress',
  pending: 'task-row',
  completed: 'task-row task-row--completed',
} as const;

interface Props {
  readonly task: Task;
  readonly address: string;
  /** La tarea que se ve al lado de la lista. Si no se ve ninguna, un enlace lleva a otra página. */
  readonly currentId: string | undefined;
  readonly averageMs: number | undefined;
  readonly now: Date;
}

/** Una tarea de la lista. El círculo la lleva a su paso siguiente y el título abre su detalle. */
export function TaskRow({ task, address, currentId, averageMs, now }: Props) {
  const { id, status, title } = task;
  const { change, isBusy } = useStatusChange(task);
  const elapsed = elapsedMs(task, now);

  return (
    <li className={CLASS_NAMES[status]} data-task-id={id}>
      <button
        type="button"
        className="task-row__check"
        aria-label={`${isBusy ? saving : actions[status]} ${title}`}
        aria-disabled={isBusy}
        onClick={() => {
          change(NEXT_STATUS[status]);
        }}
      >
        {isBusy && <SpinnerIcon className="spin" />}
        {!isBusy && status === 'completed' && <CheckIcon />}
        {!isBusy && status === 'in_progress' && (
          <Ring
            arcs={[{ tone: 'blue', value: progressPercent(elapsed, averageMs) }]}
            total={100}
            size={24}
            thickness={4}
          />
        )}
      </button>
      <Link
        to={address}
        className="task-row__title"
        aria-current={id === currentId ? 'true' : undefined}
        preventScrollReset={currentId !== undefined}
      >
        {title}
      </Link>
      <span className="task-row__time">
        <span className="visually-hidden">{`${times[status]} `}</span>
        {formatDuration(elapsed)}
      </span>
    </li>
  );
}
