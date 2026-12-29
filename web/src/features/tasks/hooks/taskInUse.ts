import { createContext, use, useCallback, useEffect, useRef } from 'react';

/** Avisa que quedó algo abierto sobre la tarea que se ve. Devuelve con qué avisar que se cerró. */
export const taskInUse = createContext<() => () => void>(() => () => undefined);

/** Para lo que se perdería al cambiar de tarea: mientras esté abierto, la página no pasa a otra por su cuenta. */
export function useKeepTask(): void {
  const open = use(taskInUse);
  useEffect(() => open(), [open]);
}

/** Lo que la página necesita para saber si hay algo abierto. No la vuelve a dibujar: se pregunta al momento de decidir. */
export function useTaskInUse() {
  const openCount = useRef(0);
  const open = useCallback(() => {
    openCount.current += 1;
    return () => {
      openCount.current -= 1;
    };
  }, []);
  return { open, isInUse: (): boolean => openCount.current > 0 };
}
