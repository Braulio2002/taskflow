import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expectAccessible } from './support/accessibility.ts';
import { generateReport, showReport } from './support/reports.ts';
import { registerWithTasks } from './support/tasks.ts';
import { expect, test } from './support/test.ts';

const TASKS = [
  { title: 'Pagar la luz', status: 'completed' },
  { title: 'Reunión de fin de año', status: 'completed' },
  { title: 'Preparar la demo', status: 'in_progress' },
  { title: 'Enviar la factura' },
] as const;

const progressOf = (page: Page) => page.getByRole('region', { name: 'Avance' });

test('FR-13 FR-14 FR-16 a report is generated, and says when the tasks changed after it', async ({ page }) => {
  await registerWithTasks(page, TASKS);

  await generateReport(page);
  await expect(progressOf(page)).toContainText('2 de 4');
  await expect(page.getByRole('heading', { name: 'Cuánto tardó cada una' })).toBeVisible();
  await expect(page.getByText('4 tareas revisadas')).toBeVisible();
  await expect(page.getByText(/^Cambiaste/)).toBeHidden();

  await page.getByRole('link', { name: 'Tareas' }).click();
  await page.getByRole('button', { name: 'Completar Preparar la demo' }).click();
  await expect(page.getByText('Completaste «Preparar la demo»')).toBeVisible();
  await page.getByRole('link', { name: 'Reporte' }).click();
  await expect(page.getByText(/^Cambiaste 1 tarea después de este reporte/)).toBeVisible();

  await page.getByRole('button', { name: 'Generar otro' }).click();
  await expect(progressOf(page)).toContainText('3 de 4', { timeout: 20_000 });
  await expect(page.getByText(/^Cambiaste/)).toBeHidden();
});

test('FR-17 a report is downloaded with every task, and its address does not say who asked', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await generateReport(page);
  const request = page.waitForRequest('**/file?*');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar CSV' }).click(),
  ]);

  expect(download.suggestedFilename()).toMatch(/^reporte-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = (await readFile(await download.path(), 'utf8')).trim().split('\r\n');
  expect(lines[0]).toContain('"Tarea";"Estado"');
  expect(lines.slice(1).map((line) => line.split(';').slice(0, 2).join(' '))).toEqual(
    expect.arrayContaining(['"Reunión de fin de año" "Completada"', '"Enviar la factura" "Pendiente"']),
  );
  expect(lines).toHaveLength(1 + TASKS.length);
  expect(new URL((await request).url()).search).toBe('?format=csv');
});

test('FR-17 a double click downloads the report only once', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await generateReport(page);
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/file?')) asked.push(request.url());
  });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    // Con esta pausa el archivo llega entre los dos clics.
    page.getByRole('button', { name: 'Descargar CSV' }).dblclick({ delay: 100 }),
  ]);
  await download.path();

  expect(asked).toHaveLength(1);
});

test('FR-13 from the tasks, asking for a report takes to it', async ({ page }) => {
  // El resumen va al pie del detalle, y solo entra en pantallas altas.
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerWithTasks(page, TASKS);
  await page.getByRole('link', { name: 'Enviar la factura' }).click();

  await page.getByRole('link', { name: 'Generar reporte' }).click();

  await expect(page).toHaveURL('/report');
  await expect(progressOf(page)).toContainText('2 de 4', { timeout: 20_000 });
});

test('FR-15 a report that took too long says so, and another one can be asked for', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await showReport(page, 'timedOut');
  await page.getByRole('link', { name: 'Reporte' }).click();
  await expect(page.getByRole('heading', { name: 'No se pudo generar el reporte' })).toBeVisible();
  await expect(page.getByText('Código del error: 2B8E-40D7')).toBeVisible();
  await expect(page.getByText('Sin respuesta en 30 segundos')).toBeVisible();

  await page.unroute('**/api/v1/reports?*');
  await page.getByRole('button', { name: 'Generar otra vez' }).click();

  await expect(progressOf(page)).toContainText('2 de 4', { timeout: 20_000 });
});

test.describe('when a file does not arrive', () => {
  test.use({ expectedError: /Failed to load resource/ });

  test('FR-17 FR-18 the download can be tried again', async ({ page }) => {
    await registerWithTasks(page, TASKS);
    await generateReport(page);
    await page.route('**/file?*', async (route) => route.abort(), { times: 1 });

    await page.getByRole('button', { name: 'Descargar CSV' }).click();
    await expect(page.getByText('No se pudo descargar el reporte.')).toBeVisible();
    await expectAccessible(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Reintentar' }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/^reporte-/);
    await expect(page.getByText('No se pudo descargar el reporte.')).toBeHidden();
  });
});
