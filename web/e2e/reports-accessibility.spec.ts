import type { Page } from '@playwright/test';
import { expectAccessible, overflowOf, spillOf } from './support/accessibility.ts';
import { generateReport, showReport } from './support/reports.ts';
import { registerWithTasks } from './support/tasks.ts';
import { expect, newPerson, register, test } from './support/test.ts';

const TASKS = [{ title: 'Pagar la luz', status: 'completed' }, { title: 'Enviar la factura' }] as const;

const openReport = async (page: Page): Promise<void> => page.getByRole('link', { name: 'Reporte' }).click();

test('NFR-06 a report has no accessibility problems, from the first time to a ready one', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await openReport(page);
  await expect(page.getByRole('heading', { name: 'Todavía no tienes un reporte' })).toBeVisible();
  await expectAccessible(page);

  await generateReport(page);
  await expectAccessible(page);
});

test('NFR-06 a person without tasks finds what to do', async ({ page }) => {
  await register(page, newPerson());
  await openReport(page);
  await page.getByRole('button', { name: 'Generar reporte' }).click();

  await expect(page.getByRole('heading', { name: 'Crea una tarea primero' })).toBeVisible({ timeout: 20_000 });
  await expectAccessible(page);
});

for (const { name, title } of [
  { name: 'generating', title: 'Cómo va' },
  { name: 'timedOut', title: 'No se pudo generar el reporte' },
  { name: 'long', title: 'Las 20 que más tardaron' },
] as const) {
  test(`NFR-06 a report has no accessibility problems, and fits in 320 pixels: ${name}`, async ({ page }) => {
    await register(page, newPerson());
    await showReport(page, name);
    await openReport(page);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expectAccessible(page);

    await page.setViewportSize({ width: 320, height: 480 });

    expect(await overflowOf(page)).toBe(0);
    expect(await spillOf(page.getByRole('main'))).toBe(0);
    await expectAccessible(page);
  });
}

test.describe('when the API does not answer', () => {
  test.use({ expectedError: /Failed to load resource/ });

  test('NFR-06 waiting and failing have no accessibility problems', async ({ page }) => {
    await register(page, newPerson());
    let canAnswer = (): void => undefined;
    const isTimeToAnswer = new Promise<void>((resolve) => {
      canAnswer = resolve;
    });
    await page.route('**/api/v1/reports?*', async (route) => {
      await isTimeToAnswer;
      await route.abort();
    });

    await openReport(page);
    await expect(page.getByText('Cargando tu reporte')).toBeAttached();
    await expectAccessible(page);

    canAnswer();
    await expect(page.getByRole('heading', { name: 'No se pudo abrir tu reporte' })).toBeVisible();
    await expectAccessible(page);
  });
});

test('NFR-06 a report can be generated only with the keyboard', { tag: '@keyboard' }, async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await generateReport(page);
  const generate = page.getByRole('button', { name: 'Generar otro' });

  await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Descargar CSV' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(generate).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: 'Cómo va' })).toBeVisible();
  await expect(page.getByText('Tu reporte está listo')).toBeAttached({ timeout: 20_000 });
  await expect(generate).toBeFocused();
});
