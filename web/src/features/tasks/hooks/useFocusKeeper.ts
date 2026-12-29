import { focusPageTitle } from '../../../shared/focus/page-focus.ts';
import { useLostFocus } from '../../../shared/hooks/useLostFocus.ts';

interface Place {
  readonly taskId: string | undefined;
  /** El lugar de su fila en la lista, o -1 si no estaba en ella. */
  readonly position: number;
}

const findRows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('li[data-task-id]'));

function toPlace(control: Element): Place {
  const task = control.closest<HTMLElement>('[data-task-id]');
  return { taskId: task?.dataset.taskId, position: findRows().findIndex((row) => row === task) };
}

/** La fila de la misma tarea, que pudo pasar a otro grupo o volver a verse, o la que quedó en el lugar de la suya. */
function findNearestRow({ taskId, position }: Place): HTMLElement | undefined {
  const rows = findRows();
  const own = rows.find((row) => row.dataset.taskId === taskId);
  return own ?? (position < 0 ? undefined : (rows[position] ?? rows.at(-1)));
}

/**
 * Si el control con el foco desaparece, sigue en la fila más cercana y, si no hay, en el título. Un aviso no está en
 * ninguna fila: habla de `noticeTaskId`.
 */
export function useFocusKeeper(noticeTaskId: string | undefined): void {
  useLostFocus(toPlace, ({ taskId = noticeTaskId, position }) => {
    const link = findNearestRow({ taskId, position })?.querySelector('a');
    if (link) {
      link.focus();
      // Si el aviso aparece en este mismo momento, Safari no la descubre y queda tapada.
      link.scrollIntoView({ block: 'nearest' });
    } else focusPageTitle();
  });
}
