import { http, HttpResponse } from 'msw/http';
import { api } from './api.ts';
import { NOW, taskId } from './tasks-api.ts';

export const REPORTS = '/api/v1/reports';
export const REPORT_FILE = `${REPORTS}/:id/file`;

const SECOND_MS = 1000;
/** A tantos segundos del pedido, que se hizo a la hora de las pruebas. */
const after = (seconds: number): string => new Date(NOW.getTime() + seconds * SECOND_MS).toISOString();

export const reportId = (number: number): string => `019a5b1e-0000-7e8f-9a0b-${String(number).padStart(12, '0')}`;

const requested = (number: number) => ({
  id: reportId(number),
  requestedAt: after(0),
  correlationId: '2b8e40d7-0d4e-4b6a-8c1f-5e2d3a4b5c6d',
});

const HOUR = 3600;

/** Cuatro tareas: dos completadas, una en curso y una pendiente. */
const result = {
  total: 4,
  pending: 1,
  inProgress: 1,
  completed: 2,
  averageResolutionSeconds: 6 * HOUR,
  slowest: [
    { taskId: taskId(1), title: 'Cerrar el mes', resolutionSeconds: 8 * HOUR },
    { taskId: taskId(2), title: 'Comprar pan', resolutionSeconds: 4 * HOUR },
  ],
};

/** El resultado de quien no tiene ninguna tarea completada (BR-08). */
export const noneCompleted = { ...result, completed: 0, total: 2, averageResolutionSeconds: null, slowest: [] };
/** El de quien no tiene ninguna tarea. */
export const noTasks = { ...noneCompleted, total: 0, pending: 0, inProgress: 0 };

export const inProgressReport = (number = 1) => ({
  ...requested(number),
  status: 'in_progress',
  expiresAt: after(30),
});

export function readyReport(number = 1, { changedTasks = 0, changes = {} }: ReadyOptions = {}) {
  return {
    ...requested(number),
    status: 'ready',
    calculatedAt: after(2),
    readyAt: after(3),
    result: { ...result, ...changes },
    changedTasks,
  };
}

interface ReadyOptions {
  readonly changedTasks?: number;
  readonly changes?: Partial<Omit<typeof result, 'averageResolutionSeconds'>> & {
    readonly averageResolutionSeconds?: number | null;
  };
}

export const failedReport = (failureCode = 'REPORT_TIMED_OUT', number = 1) => ({
  ...requested(number),
  status: 'failed',
  failedAt: after(30),
  failureCode,
});

/** Un reporte como lo entrega la API. */
export type StoredReport = ReturnType<typeof inProgressReport | typeof readyReport | typeof failedReport>;

/** Lo que responde la API al pedir el último reporte. */
export const latest = (report?: StoredReport) => HttpResponse.json({ items: report === undefined ? [] : [report] });

/**
 * Responde como la API, con este reporte como el último. `show` cambia cuál es, como cuando el servicio termina uno. Un
 * `api.use` posterior de la prueba manda sobre esto.
 */
export function serveReports(report?: StoredReport) {
  let current = report;
  const timeZones: string[] = [];
  api.use(
    http.get(REPORTS, () => latest(current)),
    http.post(REPORTS, async ({ request }) => {
      const { timeZone } = (await request.json()) as { timeZone: string };
      timeZones.push(timeZone);
      if (current?.status !== 'in_progress') current = inProgressReport(9);
      return HttpResponse.json(current, { status: 202 });
    }),
  );
  return {
    /** Las zonas horarias con las que se pidió cada reporte. */
    timeZones,
    show: (next: StoredReport): void => {
      current = next;
    },
  };
}

/** El archivo de un reporte, como lo manda la API. */
export const reportCsv = () =>
  new HttpResponse('Tarea;Estado\r\nComprar pan;Completada\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="reporte-2026-12-28.csv"',
    },
  });
