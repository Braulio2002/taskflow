import { http, HttpResponse, type HttpHandler } from 'msw/http';
import { api, problem } from './api.ts';

type Status = 'pending' | 'in_progress' | 'completed';

/** Una tarea como la entrega la API. */
export interface StoredTask {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly status: Status;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly version: number;
}

/** Lo que pidió la web al cambiar algo. */
interface ReceivedRequest {
  readonly method: string;
  readonly path: string;
  readonly body: object | undefined;
  readonly idempotencyKey: string | null;
}

type Content = Pick<StoredTask, 'title' | 'description'>;

export const TASKS = '/api/v1/tasks';
export const TASK = `${TASKS}/:id`;
export const TASK_STATUS = `${TASK}/status`;
export const SUMMARY = `${TASKS}/summary`;

/** La hora de las pruebas que muestran tiempos: 28 de diciembre, 09:20 en Lima. */
export const NOW = new Date('2026-12-28T14:20:00.000Z');

const HOUR_MS = 3_600_000;
const hoursAgo = (hours: number): string => new Date(NOW.getTime() - hours * HOUR_MS).toISOString();

export const taskId = (number: number): string => `019a5b1e-6c7d-7e8f-9a0b-${String(number).padStart(12, '0')}`;

/** Cada una se creó una hora antes que la del número anterior, empezó hace una hora y terminó hace media. */
export function storedTask(number: number, status: Status, changes: Partial<StoredTask> = {}): StoredTask {
  return {
    id: taskId(number),
    title: `Tarea ${number}`,
    description: '',
    status,
    createdAt: hoursAgo(number + 1),
    startedAt: status === 'pending' ? null : hoursAgo(1),
    completedAt: status === 'completed' ? hoursAgo(0.5) : null,
    version: 1,
    ...changes,
  };
}

export function summaryOf(tasks: readonly StoredTask[]) {
  const count = (status: Status): number => tasks.filter((task) => task.status === status).length;
  const seconds = tasks.flatMap(({ createdAt, completedAt }) =>
    completedAt === null ? [] : [(Date.parse(completedAt) - Date.parse(createdAt)) / 1000],
  );
  const sum = seconds.reduce((total, value) => total + value, 0);
  return {
    total: tasks.length,
    pending: count('pending'),
    inProgress: count('in_progress'),
    completed: count('completed'),
    averageResolutionSeconds: seconds.length === 0 ? null : Math.floor(sum / seconds.length),
  };
}

export function pageOf(tasks: readonly StoredTask[], start = 0, size = 50) {
  const end = start + size;
  return { items: tasks.slice(start, end), nextCursor: end < tasks.length ? String(end) : null };
}

const answerWith = (task: StoredTask | undefined) =>
  task === undefined ? problem(404, 'TASK_NOT_FOUND') : HttpResponse.json(task);

/** BR-02: volver a pendientes borra el inicio, y reabrir borra el fin. */
function datesIn(status: Status, { startedAt }: StoredTask): Pick<StoredTask, 'startedAt' | 'completedAt'> {
  const now = NOW.toISOString();
  return {
    startedAt: status === 'pending' ? null : (startedAt ?? now),
    completedAt: status === 'completed' ? now : null,
  };
}

/** Guarda tareas en memoria. Sus cambios valen como los que alguien hace desde otro lugar. */
class TaskShelf {
  #tasks: readonly StoredTask[];

  constructor(tasks: readonly StoredTask[]) {
    this.#tasks = tasks;
  }

  find(id: string): StoredTask | undefined {
    return this.#tasks.find((task) => task.id === id);
  }

  search(text: string): readonly StoredTask[] {
    return this.#tasks.filter(({ title }) => title.toLowerCase().includes(text.toLowerCase()));
  }

  add(content: Content): StoredTask {
    const task = storedTask(900 + this.#tasks.length, 'pending', { ...content, createdAt: NOW.toISOString() });
    this.#tasks = [task, ...this.#tasks];
    return task;
  }

  change(id: string, changes: Partial<StoredTask>): void {
    const update = (task: StoredTask): StoredTask => ({ ...task, version: task.version + 1, ...changes });
    this.#tasks = this.#tasks.map((task) => (task.id === id ? update(task) : task));
  }

  remove(id: string): void {
    this.#tasks = this.#tasks.filter((task) => task.id !== id);
  }
}

const searchOf = (request: Request): URLSearchParams => new URL(request.url).searchParams;
const idOf = (request: Request): string => new URL(request.url).pathname.split('/')[4] ?? '';

function readsOf(shelf: TaskShelf, pageSize: number): HttpHandler[] {
  const search = (request: Request) => shelf.search(searchOf(request).get('search') ?? '');
  return [
    http.get(SUMMARY, ({ request }) => HttpResponse.json(summaryOf(search(request)))),
    http.get(TASKS, ({ request }) => {
      const query = searchOf(request);
      const tasks = search(request).filter(({ status }) => status === query.get('status'));
      return HttpResponse.json(pageOf(tasks, Number(query.get('cursor')), pageSize));
    }),
    http.get(TASK, ({ request }) => answerWith(shelf.find(idOf(request)))),
  ];
}

function writesOf(shelf: TaskShelf, received: ReceivedRequest[]): HttpHandler[] {
  const receive = async <Body extends object>(request: Request): Promise<Body> => {
    const text = await request.text();
    const body = (text === '' ? undefined : JSON.parse(text)) as Body;
    const { pathname } = new URL(request.url);
    const idempotencyKey = request.headers.get('idempotency-key');
    received.push({ method: request.method, path: pathname, body, idempotencyKey });
    return body;
  };
  return [
    http.post(TASKS, async ({ request }) =>
      HttpResponse.json(shelf.add(await receive<Content>(request)), { status: 201 }),
    ),
    http.put(TASK_STATUS, async ({ request }) => {
      const { status } = await receive<Pick<StoredTask, 'status'>>(request);
      const task = shelf.find(idOf(request));
      if (task !== undefined) shelf.change(task.id, { status, ...datesIn(status, task) });
      return answerWith(shelf.find(idOf(request)));
    }),
    http.patch(TASK, async ({ request }) => {
      const { version, ...content } = await receive<Content & Pick<StoredTask, 'version'>>(request);
      const task = shelf.find(idOf(request));
      // FR-09: si ya tiene ese texto no hay nada que guardar ni que pisar, sea cual sea su versión.
      if (task?.title === content.title && task.description === content.description) return answerWith(task);
      if (task !== undefined && task.version !== version) return problem(409, 'TASK_CHANGED_MEANWHILE');
      if (task !== undefined) shelf.change(task.id, content);
      return answerWith(shelf.find(idOf(request)));
    }),
    http.delete(TASK, async ({ request }) => {
      await receive(request);
      if (shelf.find(idOf(request)) === undefined) return problem(404, 'TASK_NOT_FOUND');
      shelf.remove(idOf(request));
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

/** Responde como la API, con estas tareas. Un `api.use` posterior de la prueba manda sobre esto. */
export function serveTasks(tasks: readonly StoredTask[], { pageSize = 50 } = {}) {
  const shelf = new TaskShelf(tasks);
  const received: ReceivedRequest[] = [];
  api.use(...readsOf(shelf, pageSize), ...writesOf(shelf, received));
  return { shelf, received };
}
