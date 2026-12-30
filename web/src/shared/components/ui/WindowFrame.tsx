import { useMemo, useState, type ReactNode } from 'react';
import { noticeRegions } from './NoticeRegions.ts';
import './WindowFrame.css';

interface Props {
  /** Cómo se reparte la ventana en columnas. Sin decirlo, es una sola. */
  readonly layout?: 'access' | 'app';
  readonly children: ReactNode;
}

/** La ventana blanca sobre el campo de cubos. En el celular es una hoja que llega a los bordes, con los cubos arriba. */
export function WindowFrame({ layout, children }: Props) {
  const [success, setSuccess] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<HTMLElement | null>(null);
  const regions = useMemo(() => ({ success, error }), [success, error]);

  return (
    <div className="frame">
      {/* Las regiones existen antes que los avisos: así los lectores de pantalla los leen al aparecer. */}
      <div role="status" className="frame__notice" ref={setSuccess} />
      <div role="alert" className="frame__notice" ref={setError} />
      <div className={layout === undefined ? 'window' : `window window--${layout}`}>
        <noticeRegions.Provider value={regions}>{children}</noticeRegions.Provider>
      </div>
    </div>
  );
}
