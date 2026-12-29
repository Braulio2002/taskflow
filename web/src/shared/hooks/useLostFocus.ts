import { useEffect, useRef } from 'react';
import { isFocusLost } from '../focus/page-focus.ts';

/**
 * Cuando el control con el foco desaparece, quien usa el teclado quedaría al principio de la página. `describe` anota
 * dónde está cada control al recibir el foco, y con eso `recover` lo lleva a otro lugar si el control ya no está.
 */
export function useLostFocus<Place>(describe: (control: Element) => Place, recover: (place: Place) => void): void {
  const last = useRef<{ readonly control: Element; readonly place: Place }>(undefined);

  useEffect(() => {
    const remember = ({ target }: FocusEvent): void => {
      if (target instanceof Element) last.current = { control: target, place: describe(target) };
    };
    document.addEventListener('focusin', remember);
    return () => {
      document.removeEventListener('focusin', remember);
    };
  }, [describe]);

  // En cada cambio de la página, porque cualquiera puede haberse llevado el control.
  useEffect(() => {
    const lost = last.current;
    if (lost === undefined || lost.control.isConnected) return;
    last.current = undefined;
    if (isFocusLost()) recover(lost.place);
  });
}
