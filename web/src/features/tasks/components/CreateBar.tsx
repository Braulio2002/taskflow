import { useId, type FocusEvent } from 'react';
import { ArrowUpIcon, PlusIcon, SpinnerIcon, WarningCircleIcon } from '../../../shared/components/ui/index.ts';
import { sharedTexts } from '../../../shared/constants/shared.texts.ts';
import type { FailureDescription } from '../../../shared/services/describe-failure.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useTaskCreation } from '../hooks/useTaskCreation.ts';
import './CreateBar.css';

const texts = tasksTexts.creation;

interface Props {
  /** Si no, la barra no se dibuja, pero recuerda lo escrito. */
  readonly isVisible: boolean;
}

/**
 * Para escribir una tarea sin salir de la lista. Al usarla se abre y deja agregar una descripción (FR-05). Lo escrito
 * vive aquí y no en la página: con muchas tareas, volver a dibujarlas todas demoraba cada tecla.
 */
export function CreateBar({ isVisible }: Props) {
  const creation = useTaskCreation();
  const { isOpen, isBusy, problem } = creation;
  const noteId = useId();
  const classNames = ['create-bar__box'];
  if (isOpen) classNames.push('create-bar__box--open');
  if (problem !== undefined && !isBusy) classNames.push('create-bar__box--failed');
  if (!isVisible) return null;

  return (
    <div className="create-bar">
      <form
        className={classNames.join(' ')}
        aria-label={texts.submit}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          creation.submit(event.currentTarget);
        }}
      >
        {/* Existe antes que los errores: así los lectores de pantalla los leen al aparecer. */}
        <div role="alert" id={noteId}>
          {problem !== undefined && !isBusy && <Problem {...problem} />}
        </div>
        <div className="create-bar__line">
          <PlusIcon />
          <TitleField creation={creation} noteId={noteId} />
          <button type="submit" className="create-bar__submit" aria-label={texts.submit} aria-disabled={isBusy}>
            {isBusy ? <SpinnerIcon className="spin" /> : <ArrowUpIcon />}
          </button>
        </div>
        {isOpen && <DescriptionField creation={creation} noteId={noteId} />}
      </form>
      <p className="visually-hidden" role="status">
        {isBusy && texts.submitting}
      </p>
    </div>
  );
}

interface FieldProps {
  readonly creation: ReturnType<typeof useTaskCreation>;
  /** El `id` del error, que es uno para los dos campos. */
  readonly noteId: string;
}

function TitleField({ creation, noteId }: FieldProps) {
  const id = useId();
  return (
    <>
      <label className="visually-hidden" htmlFor={id}>
        {texts.title}
      </label>
      <input
        {...creation.titleField}
        id={id}
        className="create-bar__title"
        placeholder={texts.titleHint}
        autoComplete="off"
        readOnly={creation.isBusy}
        aria-invalid={creation.isTitleInvalid}
        aria-describedby={noteId}
        onFocus={creation.open}
        onInput={creation.open}
        onBlur={leaveWithFocus(creation.leave)}
      />
    </>
  );
}

function DescriptionField({ creation, noteId }: FieldProps) {
  const id = useId();
  return (
    <>
      <label className="visually-hidden" htmlFor={id}>
        {texts.description}
      </label>
      <textarea
        {...creation.descriptionField}
        id={id}
        className="create-bar__description"
        rows={1}
        placeholder={texts.descriptionHint}
        readOnly={creation.isBusy}
        aria-invalid={creation.isDescriptionInvalid}
        aria-describedby={noteId}
        onBlur={leaveWithFocus(creation.leave)}
      />
    </>
  );
}

/** Pasar de un campo a otro, o al botón, no es salir de la barra. */
function leaveWithFocus(leave: () => void) {
  return ({ currentTarget, relatedTarget }: FocusEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (currentTarget.form?.contains(relatedTarget) !== true) leave();
  };
}

function Problem({ text, errorCode }: FailureDescription) {
  return (
    <p className="create-bar__error">
      <WarningCircleIcon />
      <span>
        {text}
        {errorCode !== undefined && ` ${sharedTexts.errorCode(errorCode)}`}
      </span>
    </p>
  );
}
