import { Notice } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useStatusChange } from '../hooks/useStatusChange.ts';
import { useTaskDeletion } from '../hooks/useTaskDeletion.ts';
import type { TaskEvent } from '../types/task-event.ts';
import type { Task, TaskStatus } from '../types/task.ts';

const { events } = tasksTexts;

type PlainKind = Exclude<
  TaskEvent['kind'],
  'completed' | 'change-failed' | 'deletion-failed' | 'edit-failed' | 'moved' | 'edited'
>;

/** Los que solo dicen qué pasó, sin un botón. */
const PLAIN_NOTICES: Readonly<
  Record<PlainKind, { readonly tone: 'success' | 'error'; readonly toText: (title: string) => string }>
> = {
  created: { tone: 'success', toText: events.created },
  deleted: { tone: 'success', toText: events.deleted },
  missing: { tone: 'error', toText: events.missing },
  'changed-meanwhile': { tone: 'error', toText: events.changedMeanwhile },
};

const isPlain = (kind: TaskEvent['kind']): kind is PlainKind => kind in PLAIN_NOTICES;

interface Props {
  readonly event: TaskEvent;
  readonly onDismiss: () => void;
}

/** Cuenta cómo terminó un cambio y ofrece deshacerlo o reintentarlo. Lo que ya se ve en la lista no lleva aviso. */
export function TaskNotice({ event, onDismiss }: Props) {
  const { kind, task } = event;
  if (isPlain(kind)) {
    const { tone, toText } = PLAIN_NOTICES[kind];
    return <Notice tone={tone} text={toText(task.title)} onExpire={onDismiss} />;
  }
  switch (kind) {
    case 'completed':
      return (
        <ChangeNotice
          tone="success"
          text={events.completed(task.title)}
          actionText={events.undo}
          task={task}
          status="in_progress"
          onDismiss={onDismiss}
        />
      );
    case 'change-failed':
      return (
        <ChangeNotice
          tone="error"
          text={events.changeFailed[task.status]}
          actionText={events.retry}
          task={task}
          status={event.status}
          onDismiss={onDismiss}
        />
      );
    case 'deletion-failed':
      return <DeletionNotice task={task} onDismiss={onDismiss} />;
    case 'edit-failed':
      // Es lo único que queda del texto perdido: no se va solo.
      return (
        <Notice tone="error" text={events.editFailed(task.title)} action={{ text: events.close, onClick: onDismiss }} />
      );
    case 'moved':
    case 'edited':
      return null;
  }
}

interface ChangeProps {
  readonly tone: 'success' | 'error';
  readonly text: string;
  readonly actionText: string;
  readonly task: Task;
  /** El estado al que lleva el botón. */
  readonly status: TaskStatus;
  readonly onDismiss: () => void;
}

function ChangeNotice({ tone, text, actionText, task, status, onDismiss }: ChangeProps) {
  const { change, isBusy } = useStatusChange(task);
  const action = {
    text: actionText,
    onClick: () => {
      change(status);
    },
  };
  return <Notice tone={tone} text={text} action={action} isBusy={isBusy} onExpire={onDismiss} />;
}

function DeletionNotice({ task, onDismiss }: Pick<ChangeProps, 'task' | 'onDismiss'>) {
  const { remove, isBusy } = useTaskDeletion(task);
  const action = {
    text: events.retry,
    onClick: () => {
      remove();
    },
  };
  return <Notice tone="error" text={events.deletionFailed} action={action} isBusy={isBusy} onExpire={onDismiss} />;
}
