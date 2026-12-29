import { useEffect, useRef } from 'react';
import { focusPageTitle, isFocusLost } from '../../../shared/focus/page-focus.ts';

interface Place {
  readonly control: Element;
  readonly taskId: string | undefined;
  /** El lugar de su fila en la lista, o -1 si no estaba en ella. */
  readonly position: number;
}

const findRows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('li[data-task-id]'));

function toPlace(control: Element): Place {
  const task = control.closest<HTMLElement>('[data-task-id]');
  const position = findRows().findIndex((row) => row === task);
  return { control, taskId: task?.dataset.taskId, position };
}

/** La fila de la misma tarea, que pudo pasar a otro grupo o volver a verse, o la que quedó en el lugar de la suya. */
function findNearestRow({ taskId, position }: Place): HTMLElement | undefined {
  const rows = findRows();
  const own = rows.find((row) => row.dataset.taskId === taskId);
  return own ?? (position < 0 ? undefined : (rows[position] ?? rows.at(-1)));
}

/**
 * Cuando el control con el foco desaparece, quien usa el teclado quedaría al principio de la página. En lugar de eso
 * sigue en la fila más cercana y, si no hay, en el título. Un aviso no está en ninguna fila: habla de `noticeTaskId`.
 */
export function useFocusKeeper(noticeTaskId: string | undefined): void {
  const last = useRef<Place>(undefined);

  useEffect(() => {
    const remember = ({ target }: FocusEvent): void => {
      if (target instanceof Element) last.current = toPlace(target);
    };
    document.addEventListener('focusin', remember);
    return () => {
      document.removeEventListener('focusin', remember);
    };
  }, []);

  // En cada cambio de la página, porque cualquiera puede haberse llevado el control.
  useEffect(() => {
    const place = last.current;
    if (place === undefined || place.control.isConnected) return;
    last.current = undefined;
    if (!isFocusLost()) return;
    const row = findNearestRow({ ...place, taskId: place.taskId ?? noticeTaskId });
    const link = row?.querySelector('a');
    if (link) {
      link.focus();
      // Si el aviso aparece en este mismo momento, Safari no la descubre y queda tapada.
      link.scrollIntoView({ block: 'nearest' });
    } else focusPageTitle();
  });
}
