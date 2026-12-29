import type { ComponentPropsWithRef, MouseEvent, ReactNode } from 'react';
import { Link, type To } from 'react-router';
import './Button.css';
import { SpinnerIcon } from './icons.ts';

type Variant = 'primary' | 'light' | 'danger' | 'text';

interface Props extends Omit<ComponentPropsWithRef<'button'>, 'className' | 'type' | 'disabled'> {
  readonly type?: 'button' | 'submit';
  readonly variant?: Variant;
  readonly icon?: ReactNode;
  /** Mientras se envía: los clics repetidos no hacen nada. */
  readonly isBusy?: boolean;
  readonly isDisabled?: boolean | undefined;
}

/** Cuando no se puede usar conserva el foco. Con el atributo `disabled`, quien navega con el teclado lo perdería. */
export function Button(props: Readonly<Props>) {
  const { type = 'button', variant = 'primary', icon, isBusy = false, isDisabled = false, onClick, ...rest } = props;
  const { children, ...attributes } = rest;
  const isInactive = isBusy || isDisabled;
  return (
    <button
      {...attributes}
      type={type}
      className={`button button--${variant}`}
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

interface LinkProps {
  readonly to: To;
  readonly variant?: Variant;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
}

/** Un enlace que se ve como botón: lleva a otra página en lugar de hacer algo. */
export function ButtonLink({ to, variant = 'primary', icon, children }: LinkProps) {
  return (
    <Link to={to} className={`button button--${variant}`}>
      {icon}
      {children}
    </Link>
  );
}
