import type { ComponentPropsWithRef, ReactNode } from 'react';
import './IconButton.css';

interface Props extends Omit<ComponentPropsWithRef<'button'>, 'className' | 'type' | 'aria-label'> {
  /** Lo que hace. No se ve: lo dice el lector de pantalla. */
  readonly label: string;
  readonly children: ReactNode;
}

/** Un botón que es solo un ícono. */
export function IconButton({ label, children, ...button }: Readonly<Props>) {
  return (
    <button {...button} type="button" className="icon-button" aria-label={label}>
      {children}
    </button>
  );
}
