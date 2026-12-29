import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { generateReport } from './support/reports.ts';
import { writeTask } from './support/tasks.ts';
import { expect, newPerson, register, test } from './support/test.ts';

const [DEMO, INVOICE, CONTRACT, SUPPLIER] = [
  'Preparar la demo',
  'Enviar la factura',
  'Revisar el contrato',
  'Llamar al proveedor',
] as const;

/** Lo que dice el reporte: completadas, en curso y pendientes, en el orden de su leyenda. */
async function expectCounts(page: Page, [completed, inProgress, pending]: readonly [number, number, number]) {
  const progress = page.getByRole('region', { name: 'Avance' });
  const counts = [completed, inProgress, pending].map(String);
  // Generar otro toma unos segundos, y mientras tanto no hay números.
  await expect(progress.getByRole('definition')).toHaveText(counts, { timeout: 20_000 });
  await expect(progress).toContainText(`${completed} de ${completed + inProgress + pending}`);
}

/** El archivo tal como se guardó: la marca de inicio, las columnas y el estado, la fecha y los minutos de cada tarea. */
async function readCsv(download: Download) {
  const text = await readFile(await download.path(), 'utf8');
  const [header, ...rows] = text
    .slice(1)
    .trimEnd()
    .split('\r\n')
    .map((line) => line.slice(1, -1).split('";"'));
  const tasks = rows.map(([title = '', status, created, completed, minutes]) => [
    title,
    { status, created, completed, minutes },
  ]);
  return { mark: text.charAt(0), header, tasks: Object.fromEntries(tasks) as unknown };
}

async function downloadReport(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar CSV' }).click(),
  ]);
  return readCsv(download);
}

const DATE = expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) as unknown;

const completed = {
  status: 'Completada',
  created: DATE,
  completed: DATE,
  minutes: expect.stringMatching(/^\d+$/) as unknown,
};
const open = (status: 'En curso' | 'Pendiente') => ({ status, created: DATE, completed: '', minutes: '' });

async function createAndMoveTasks(page: Page): Promise<void> {
  for (const title of [DEMO, INVOICE, CONTRACT, SUPPLIER]) {
    await writeTask(page, title);
    await expect(page.getByText(`Creaste «${title}»`)).toBeVisible();
  }
  for (const title of [DEMO, INVOICE, CONTRACT]) {
    await page.getByRole('button', { name: `Empezar ${title}` }).click();
    await expect(page.getByRole('button', { name: `Completar ${title}` })).toBeVisible();
  }
  for (const title of [DEMO, INVOICE]) {
    await page.getByRole('button', { name: `Completar ${title}` }).click();
    await expect(page.getByText(`Completaste «${title}»`)).toBeVisible();
  }
}

async function findTheSupplier(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Buscar una tarea' }).click();
  await page.getByLabel('Texto que buscas').fill('proveedor');
  await expect(page.getByRole('link', { name: CONTRACT })).toBeHidden();
  await expect(page.getByRole('link', { name: SUPPLIER })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar la búsqueda' }).click();
  await expect(page.getByRole('link', { name: CONTRACT })).toBeVisible();
}

test('FR-01 FR-05 FR-06 FR-08 FR-13 FR-14 FR-16 FR-17 FR-04 one person, from a new account to signing out', async ({
  page,
}) => {
  await register(page, newPerson());
  await createAndMoveTasks(page);
  await findTheSupplier(page);

  await generateReport(page);
  await expectCounts(page, [2, 1, 1]);
  const slowest = page.locator('section', { has: page.getByRole('heading', { name: 'Cuánto tardó cada una' }) });
  await expect(slowest.getByRole('listitem')).toHaveCount(2);
  for (const title of [DEMO, INVOICE]) await expect(slowest.getByText(title)).toBeVisible();

  const first = await downloadReport(page);
  expect(first.mark).toBe('\uFEFF');
  expect(first.header).toEqual(['Tarea', 'Estado', 'Creada', 'Completada', 'Tardó (minutos)']);
  expect(first.tasks).toEqual({
    [DEMO]: completed,
    [INVOICE]: completed,
    [CONTRACT]: open('En curso'),
    [SUPPLIER]: open('Pendiente'),
  });

  await page.getByRole('link', { name: 'Tareas' }).click();
  await page.getByRole('button', { name: `Completar ${CONTRACT}` }).click();
  await expect(page.getByText(`Completaste «${CONTRACT}»`)).toBeVisible();
  await page.getByRole('link', { name: 'Reporte', exact: true }).click();
  await expect(page.getByText(/^Cambiaste 1 tarea después de este reporte/)).toBeVisible();
  // El reporte ya hecho no se mueve solo.
  await expectCounts(page, [2, 1, 1]);

  await page.getByRole('button', { name: 'Generar otro' }).click();
  await expectCounts(page, [3, 0, 1]);
  await expect(page.getByText(/^Cambiaste/)).toBeHidden();
  expect((await downloadReport(page)).tasks).toMatchObject({ [CONTRACT]: completed, [SUPPLIER]: open('Pendiente') });

  await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
});
