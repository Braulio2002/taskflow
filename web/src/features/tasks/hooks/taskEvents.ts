import { createContext } from 'react';
import type { TaskEvent } from '../types/task-event.ts';

/** Por dónde se le cuenta a la página cómo terminó un cambio, aunque la fila que lo pidió ya no esté. */
export const taskEvents = createContext<(event: TaskEvent) => void>(() => undefined);
