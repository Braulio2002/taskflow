import type { ReactNode } from 'react';
import './WindowFrame.css';

interface Props {
  /** Cómo se reparte la ventana en columnas. Sin decirlo, es una sola. */
  readonly layout?: 'access' | 'app';
  /** Un aviso sobre la ventana. */
  readonly notice?: ReactNode;
  readonly children: ReactNode;
}

/** La ventana blanca sobre el campo de cubos. En el celular desaparece y el contenido ocupa la pantalla. */
export function WindowFrame({ layout, notice, children }: Props) {
  return (
    <div className="frame">
      {/* La región existe antes que el aviso: así los lectores de pantalla lo leen al aparecer. */}
      <div role="alert" className="frame__notice">
        {notice}
      </div>
      <div className={layout === undefined ? 'window' : `window window--${layout}`}>{children}</div>
    </div>
  );
}
