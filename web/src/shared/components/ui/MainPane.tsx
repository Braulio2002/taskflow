import type { ReactNode } from 'react';
import './MainPane.css';

interface Props {
  readonly children: ReactNode;
}

/** El contenido principal de una página, que se desplaza dentro de la ventana. */
export function MainPane({ children }: Props) {
  return (
    <main className="pane">
      <div className="pane__scroll">
        <div className="pane__content">{children}</div>
      </div>
    </main>
  );
}
