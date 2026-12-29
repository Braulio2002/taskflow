import type { Task, TaskStatus } from './task.ts';

/** Cómo terminó algo que se hizo con una tarea. La página lo cuenta y sigue a la tarea. */
export type TaskEvent =
  | {
      readonly kind: 'created';
      readonly task: Task;
      /** La dirección en la que se estaba al enviarla. */
      readonly from: string;
    }
  | {
      readonly kind:
        | 'completed'
        | 'moved'
        | 'edited'
        /** No se guardó su texto, y su formulario ya no se ve para decirlo ahí. */
        | 'edit-failed'
        | 'deleted'
        | 'deletion-failed'
        /** Ya se había eliminado en otro lugar. */
        | 'missing'
        /** Cambió de estado en otro lugar, y desde ahí no se podía hacer lo que se pidió (BR-01). */
        | 'changed-meanwhile';
      readonly task: Task;
    }
  | { readonly kind: 'change-failed'; readonly task: Task; readonly status: TaskStatus };
