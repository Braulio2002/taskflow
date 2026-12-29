import type { ComponentPropsWithRef, MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import './Button.css';
import { SpinnerIcon } from './icons.ts';

interface Props extends Omit<ComponentPropsWithRef<'button'>, 'className' | 'type' | 'disabled'> {
  readonly type?: 'button' | 'submit';
  readonly icon?: ReactNode;
  /** Mientras se envía: los clics repetidos no hacen nada. */
  readonly isBusy?: boolean;
  readonly isDisabled?: boolean | undefined;
}

/** Cuando no se puede usar conserva el foco. Con el atributo `disabled`, quien navega con el teclado lo perdería. */
export function Button(props: Readonly<Props>) {
  const { type = 'button', icon, isBusy = false, isDisabled = false, onClick, children, ...rest } = props;
  const isInactive = isBusy || isDisabled;
  return (
    <button
      {...rest}
      type={type}
      className="button"
      aria-disabled={isInactive}
      onClick={isInactive ? ignoreClick : onClick}
    >
      {isBusy ? <SpinnerIcon className="spin" /> : icon}
      {children}
    </button>
  );
}

function ignoreClick(event: MouseEvent): void {
  event.preventDefault();
}

/** Un enlace que se ve como botón: lleva a otra página en lugar de hacer algo. */
export function ButtonLink({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  return (
    <Link to={to} className="button">
      {children}
    </Link>
  );
}
