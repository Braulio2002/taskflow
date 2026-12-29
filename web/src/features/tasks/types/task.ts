export type TaskStatus = 'in_progress' | 'pending' | 'completed';

/** Lo que escribe la persona. */
export interface TaskContent {
  readonly title: string;
  readonly description: string;
}

/** El código de lo que hay que corregir en cada texto. */
export interface ContentProblems {
  readonly title: string | undefined;
  readonly description: string | undefined;
}

interface TaskBase extends TaskContent {
  readonly id: string;
  readonly createdAt: Date;
  /** Sube con cada cambio. Sirve para notar que la tarea cambió en otro lugar (FR-09). */
  readonly version: number;
}

/** Cada estado trae las fechas que se muestran con él. */
export type Task = TaskBase &
  (
    | { readonly status: 'pending' }
    | { readonly status: 'in_progress'; readonly startedAt: Date }
    | { readonly status: 'completed'; readonly completedAt: Date }
  );

export interface TaskPage {
  readonly tasks: readonly Task[];
  /** Con qué pedir la página siguiente, si hay más. */
  readonly nextCursor: string | null;
}

export interface TaskSummary {
  readonly total: number;
  readonly counts: Readonly<Record<TaskStatus, number>>;
  /** Desde que se crea una tarea hasta que se completa. Sin completadas todavía no hay promedio (BR-08). */
  readonly averageMs: number | undefined;
}

/** Qué parte de la lista se está viendo. Lo dice la dirección. */
export interface TaskView {
  /** Lo escrito en la búsqueda, tal cual. Vacío, la búsqueda está abierta y todavía no filtra nada. */
  readonly search: string | undefined;
  /** Cuando se eligió ver un solo grupo. */
  readonly status: TaskStatus | undefined;
}
