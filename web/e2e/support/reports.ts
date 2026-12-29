import type { Page } from '@playwright/test';
import { expect } from './test.ts';

const HOUR = 3600;
const requested = {
  id: '019a5b1e-0000-7e8f-9a0b-000000000001',
  requestedAt: '2026-12-28T14:20:00.000Z',
  correlationId: '2b8e40d7-0d4e-4b6a-8c1f-5e2d3a4b5c6d',
};

const LONG_TITLES = ['Supercalifragilisticoespialidoso'.repeat(3), 'Preparar la demo de los jueves '.repeat(3).trim()];

/** Con los títulos más incómodos: uno sin espacios y otro de varias líneas. */
const result = {
  total: 1240,
  pending: 9,
  inProgress: 1,
  completed: 1230,
  averageResolutionSeconds: 30 * HOUR,
  slowest: Array.from({ length: 20 }, (_, index) => ({
    taskId: `019a5b1e-0000-7e8f-9a0b-0000000001${String(index).padStart(2, '0')}`,
    title: LONG_TITLES[index] ?? `Tarea ${index + 1}`,
    resolutionSeconds: (99 - index) * 24 * HOUR,
  })),
};

/** Reportes que el sistema no da cuando se quiere: cada uno, como lo escribe la API. */
export const reports = {
  generating: () => ({
    ...requested,
    status: 'in_progress',
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
  }),
  long: () => ({
    ...requested,
    status: 'ready',
    calculatedAt: '2026-12-28T14:20:02.000Z',
    readyAt: '2026-12-28T14:20:03.000Z',
    result,
    changedTasks: 1240,
  }),
  timedOut: () => ({
    ...requested,
    status: 'failed',
    failedAt: '2026-12-28T14:20:30.000Z',
    failureCode: 'REPORT_TIMED_OUT',
  }),
} as const;

/** Desde ahora, este es el último reporte. */
export async function showReport(page: Page, name: keyof typeof reports): Promise<void> {
  await page.route('**/api/v1/reports?*', async (route) => route.fulfill({ json: { items: [reports[name]()] } }));
}

/** Genera el primer reporte desde su página y espera a que el servicio lo termine. */
export async function generateReport(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Reporte' }).click();
  await page.getByRole('button', { name: 'Generar reporte' }).click();
  await expect(page.getByRole('heading', { name: 'Cómo se generó' })).toBeVisible({ timeout: 20_000 });
}
