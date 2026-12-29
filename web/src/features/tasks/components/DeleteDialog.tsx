import { useId, useLayoutEffect, useRef } from 'react';
import { Button } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useKeepTask } from '../hooks/taskInUse.ts';
import { useTaskDeletion } from '../hooks/useTaskDeletion.ts';
import type { Task } from '../types/task.ts';
import './DeleteDialog.css';

const { title, text, confirm, deleting, cancel } = tasksTexts.deletion;

interface Props {
  readonly task: Task;
  readonly onClose: () => void;
}

/** Pregunta antes de eliminar. */
export function DeleteDialog({ task, onClose }: Props) {
  const id = useId();
  const { dialog, firstControl } = useModal();
  const { remove, isBusy } = useTaskDeletion(task);
  useKeepTask();

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      className="delete-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault();
        if (!isBusy) onClose();
      }}
      onClose={(event) => {
        // El navegador puede cerrarlo por su cuenta con un segundo Escape.
        if (!event.currentTarget.open) onClose();
      }}
    >
      <h2 id={`${id}-title`} className="delete-dialog__title">
        {title}
      </h2>
      <p id={`${id}-text`} className="delete-dialog__text">
        {text(task.title)}
      </p>
      <div className="delete-dialog__actions">
        <Button
          variant="danger"
          isBusy={isBusy}
          onClick={() => {
            // Si falla lo dice un aviso, y el diálogo lo taparía.
            remove(onClose);
          }}
        >
          {isBusy ? deleting : confirm}
        </Button>
        <Button ref={firstControl} variant="light" isDisabled={isBusy} onClick={onClose}>
          {cancel}
        </Button>
      </div>
    </dialog>
  );
}

/**
 * Un diálogo del navegador: atrapa el foco y, al cerrarse, lo devuelve a donde estaba. En Safari un clic no le da el foco
 * al botón, así que no hay a dónde devolverlo: de eso se ocupa quien lo abre.
 */
function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstControl = useRef<HTMLButtonElement>(null);

  // Se cierra antes de salir de la página: después ya no puede devolver el foco.
  useLayoutEffect(() => {
    const opened = dialog.current;
    opened?.showModal();
    firstControl.current?.focus();
    return () => {
      opened?.close();
    };
  }, []);

  return { dialog, firstControl };
}
