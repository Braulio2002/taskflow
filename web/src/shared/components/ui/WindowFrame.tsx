import { useMemo, useState, type ReactNode } from 'react';
import { noticeRegions } from './NoticeRegions.ts';
import './WindowFrame.css';

interface Props {
  /** Lo que muestra, que decide su reparto en columnas y su fondo en el celular. Sin decirlo, aún no hay nada. */
  readonly layout?: 'access' | 'app' | 'message';
  readonly children: ReactNode;
}

/** El color de fondo de cada una en el celular. Las que no están aquí usan el celeste. */
const WHITE_ON_PHONES: readonly Props['layout'][] = ['access', 'message'];

/** La ventana blanca sobre el campo de cubos. En el celular los dos desaparecen y el contenido ocupa la pantalla. */
export function WindowFrame({ layout, children }: Props) {
  const [success, setSuccess] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<HTMLElement | null>(null);
  const regions = useMemo(() => ({ success, error }), [success, error]);

  return (
    <div className="frame">
      {/* Los colores del fondo, para la barra del navegador. Aquí no se pueden usar las variables. */}
      <meta name="theme-color" content="#1541b6" media="(width > 860px)" />
      <meta
        name="theme-color"
        content={WHITE_ON_PHONES.includes(layout) ? '#ffffff' : '#ebf3ff'}
        media="(width <= 860px)"
      />
      {/* Las regiones existen antes que los avisos: así los lectores de pantalla los leen al aparecer. */}
      <div role="status" className="frame__notice" ref={setSuccess} />
      <div role="alert" className="frame__notice" ref={setError} />
      <div className={layout === undefined ? 'window' : `window window--${layout}`}>
        <noticeRegions.Provider value={regions}>{children}</noticeRegions.Provider>
      </div>
    </div>
  );
}
