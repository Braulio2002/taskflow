import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { WarningCircleIcon } from './icons.ts';
import './TextField.css';

interface FieldProps {
  readonly label: string;
  /** Va al otro extremo de la etiqueta. Por ejemplo, que se puede dejar en blanco. */
  readonly remark?: string | undefined;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
}

export interface TextFieldProps extends Omit<ComponentPropsWithRef<'input'>, 'id' | 'className'>, FieldProps {}

interface Props extends TextFieldProps {
  readonly variant?: 'text' | 'password';
  /** Lo que va dentro de la caja, a la derecha. */
  readonly action?: ReactNode;
}

/** Un campo con su etiqueta arriba y, debajo, su ayuda o su error. */
export function TextField({ label, remark, hint, error, variant = 'text', action, ...input }: Readonly<Props>) {
  return (
    <Field label={label} remark={remark} hint={hint} error={error}>
      {(attributes) => (
        <div className="field__box">
          <input {...input} {...attributes} className={`field__input field__input--${variant}`} />
          {action}
        </div>
      )}
    </Field>
  );
}

interface TextAreaProps extends Omit<ComponentPropsWithRef<'textarea'>, 'id' | 'className'>, FieldProps {}

/** Lo mismo para un texto largo. Con `rows={1}` empieza en un renglón y crece con lo que se escribe. */
export function TextAreaField({ label, remark, hint, error, ...textArea }: Readonly<TextAreaProps>) {
  return (
    <Field label={label} remark={remark} hint={hint} error={error}>
      {(attributes) => <textarea {...textArea} {...attributes} className="field__input field__input--area" />}
    </Field>
  );
}

interface ControlAttributes {
  readonly id: string;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
}

interface WrapperProps extends FieldProps {
  readonly children: (attributes: ControlAttributes) => ReactNode;
}

/** Une la etiqueta y la nota con su control, para los lectores de pantalla. */
function Field({ label, remark, hint, error, children }: WrapperProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
        {remark !== undefined && <span className="field__remark">{remark}</span>}
      </label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': note === undefined ? undefined : noteId,
      })}
      {note !== undefined && (
        <p id={noteId} className={error === undefined ? 'field__note' : 'field__note field__note--error'}>
          {error !== undefined && <WarningCircleIcon />}
          {note}
        </p>
      )}
    </div>
  );
}
