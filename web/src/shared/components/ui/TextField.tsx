import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { WarningCircleIcon } from './icons.ts';
import './TextField.css';

export interface TextFieldProps extends Omit<ComponentPropsWithRef<'input'>, 'id' | 'className'> {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string | undefined;
}

interface Props extends TextFieldProps {
  readonly variant?: 'text' | 'password';
  /** Lo que va dentro de la caja, a la derecha. */
  readonly action?: ReactNode;
}

/** Un campo con su etiqueta arriba y, debajo, su ayuda o su error. */
export function TextField({ label, hint, error, variant = 'text', action, ...input }: Readonly<Props>) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="field__box">
        <input
          {...input}
          id={id}
          className={`field__input field__input--${variant}`}
          aria-invalid={error !== undefined}
          aria-describedby={note === undefined ? undefined : noteId}
        />
        {action}
      </div>
      {note !== undefined && (
        <p id={noteId} className={error === undefined ? 'field__note' : 'field__note field__note--error'}>
          {error !== undefined && <WarningCircleIcon />}
          {note}
        </p>
      )}
    </div>
  );
}
