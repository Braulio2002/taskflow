import { useIsMutating } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { Notice } from '../../../shared/components/ui/index.ts';
import { taskKeys } from '../constants/task.query-keys.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { useShownTask } from '../hooks/useShownTask.ts';
import type { useTaskBoard } from '../hooks/useTaskBoard.ts';
import type { ReportedEvent } from '../hooks/useTaskEvents.ts';
import type { TaskEvent } from '../types/task-event.ts';
import { TaskNotice } from './TaskNotice.tsx';

const { events, savingChange } = tasksTexts;

const IS_FAILURE: Readonly<Record<TaskEvent['kind'], boolean>> = {
  created: false,
  completed: false,
  moved: false,
  edited: false,
  deleted: false,
  'change-failed': true,
  'edit-failed': true,
  'deletion-failed': true,
  missing: true,
  'changed-meanwhile': true,
};

interface Props {
  readonly reports: readonly ReportedEvent[];
  readonly onDismiss: (order: number) => void;
  readonly list: ReturnType<typeof useTaskBoard>;
  readonly shown: ReturnType<typeof useShownTask>;
}

/** El aviso de la página. Solo cabe uno: primero lo que falló, después lo que quedó desactualizado y al final lo demás. */
export function PageNotice({ reports, onDismiss, list, shown }: Props) {
  const isTaskStale = shown.error !== null && shown.task !== undefined;
  const isStale = list.isStale || isTaskStale;
  const latest = reports.at(-1);
  const failed = reports.findLast(({ event }) => IS_FAILURE[event.kind]);
  const reported = failed ?? latest;
  const retry = (): void => {
    list.retry();
    if (isTaskStale) void shown.refetch();
  };
  return (
    <>
      <Progress latest={latest} onDismiss={onDismiss} />
      {isStale && failed === undefined ? (
        <Notice
          tone="error"
          text={events.refreshFailed}
          action={{ text: events.retry, onClick: retry }}
          isBusy={list.isRetrying || (isTaskStale && shown.isFetching)}
        />
      ) : (
        reported && (
          <TaskNotice
            key={reported.order}
            event={reported.event}
            onDismiss={() => {
              onDismiss(reported.order);
            }}
          />
        )
      )}
    </>
  );
}

interface ProgressProps extends Pick<Props, 'onDismiss'> {
  readonly latest: ReportedEvent | undefined;
}

/** Para quien no ve la pantalla: que se está guardando y los cambios que no llevan aviso. */
function Progress({ latest, onDismiss }: ProgressProps) {
  const isSaving = useIsMutating({ mutationKey: taskKeys.changes }) > 0;
  const quietText = latest && describeQuietEvent(latest.event);
  // Los avisos con un botón se quedan: puede ser justo el que se acaba de pulsar.
  const forgetQuiet = useEffectEvent(() => {
    if (latest !== undefined && quietText !== undefined) onDismiss(latest.order);
  });

  // Si lo que se empieza a guardar falla, no puede oírse otra vez que lo anterior quedó guardado.
  useEffect(() => {
    if (isSaving) forgetQuiet();
  }, [isSaving]);

  return (
    <p className="visually-hidden" role="status">
      {isSaving ? savingChange : quietText !== undefined && <span key={latest?.order}>{quietText}</span>}
    </p>
  );
}

function describeQuietEvent({ kind, task }: TaskEvent): string | undefined {
  if (kind === 'moved') return events.moved[task.status](task.title);
  return kind === 'edited' ? events.edited : undefined;
}
