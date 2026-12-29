import type { UserId } from '../../../shared/domain/user-id.ts';
import type { SearchText } from '../domain/search-text.ts';
import type { TaskSummary } from '../domain/task-summary.ts';
import type { TaskReader } from './tasks.ports.ts';

/** FR-06: las cuentas y el promedio, de todas las tareas o de las que coinciden con una búsqueda. */
export class SummarizeTasks {
  readonly #reader: TaskReader;

  constructor(reader: TaskReader) {
    this.#reader = reader;
  }

  execute(ownerId: UserId, search: SearchText | undefined): Promise<TaskSummary> {
    return this.#reader.summarize(ownerId, search);
  }
}
