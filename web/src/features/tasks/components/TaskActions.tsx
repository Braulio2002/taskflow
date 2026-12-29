import { useRef, useState, type RefObject } from 'react';
import {
  ArrowCounterClockwiseIcon,
  ArrowUUpLeftIcon,
  Button,
  CheckIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
} from '../../../shared/components/ui/index.ts';
import { useReturnFocus } from '../../../shared/hooks/useReturnFocus.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useStatusChange } from '../hooks/useStatusChange.ts';
import { NEXT_STATUS } from '../model/task-status.ts';
import type { Task } from '../types/task.ts';
import { DeleteDialog } from './DeleteDialog.tsx';
import './TaskActions.css';

const STEP_ICONS = { pending: <PlayIcon />, in_progress: <CheckIcon />, completed: <ArrowCounterClockwiseIcon /> };

interface Props {
  readonly task: Task;
  readonly editButton: RefObject<HTMLButtonElement | null>;
  readonly onEdit: () => void;
}

/** Lo que se puede hacer con una tarea: su paso siguiente y, debajo, lo demás (BR-01). */
export function TaskActions({ task, editButton, onEdit }: Props) {
  const { status } = task;
  const { change, isBusy } = useStatusChange(task);
  const stepButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="task-actions">
      <Button
        ref={stepButton}
        variant={status === 'completed' ? 'light' : 'primary'}
        icon={STEP_ICONS[status]}
        isBusy={isBusy}
        onClick={() => {
          change(NEXT_STATUS[status]);
        }}
      >
        {isBusy ? tasksTexts.saving : tasksTexts.steps[status]}
      </Button>
      <div className="task-actions__others">
        <Button ref={editButton} variant="text" icon={<PencilIcon />} isDisabled={isBusy} onClick={onEdit}>
          {tasksTexts.edit}
        </Button>
        {status === 'in_progress' && (
          <Button
            variant="text"
            icon={<ArrowUUpLeftIcon />}
            isDisabled={isBusy}
            onClick={() => {
              // Una pendiente no tiene este botón: el foco pasa al que sigue ahí.
              stepButton.current?.focus();
              change('pending');
            }}
          >
            {tasksTexts.returnToPending}
          </Button>
        )}
        <DeleteAction task={task} isDisabled={isBusy} />
      </div>
    </div>
  );
}

function DeleteAction({ task, isDisabled }: { readonly task: Task; readonly isDisabled: boolean }) {
  const [isAsking, setIsAsking] = useState(false);
  const openButton = useReturnFocus(isAsking);
  return (
    <>
      <Button
        ref={openButton}
        variant="text"
        icon={<TrashIcon />}
        isDisabled={isDisabled}
        onClick={() => {
          setIsAsking(true);
        }}
      >
        {tasksTexts.delete}
      </Button>
      {isAsking && (
        <DeleteDialog
          task={task}
          onClose={() => {
            setIsAsking(false);
          }}
        />
      )}
    </>
  );
}
