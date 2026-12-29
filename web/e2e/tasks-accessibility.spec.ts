import type { Page } from '@playwright/test';
import { expectAccessible, overflowOf, spillOf } from './support/accessibility.ts';
import { LONGEST_TITLE, registerWithTasks, writeTask } from './support/tasks.ts';
import { expect, holdAnswer, newPerson, register, test } from './support/test.ts';

const TASKS = [
  { title: 'Pagar la luz', status: 'completed' },
  { title: 'Enviar la factura', description: 'Con el detalle de las horas de noviembre.' },
  { title: 'Preparar la demo', status: 'in_progress' },
] as const;

/** Abre una tarea desde la lista. En el celular pasa a ser la página completa. */
async function openTask(page: Page, title: string): Promise<void> {
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

test('NFR-06 the list and its search have no accessibility problems', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
  await expectAccessible(page);

  await page.goto('/tasks?status=completed');
  await expect(page.getByRole('button', { name: 'Reabrir Pagar la luz' })).toBeVisible();
  await expectAccessible(page);

  await page.goto('/tasks?search=reunión');
  await expect(page.getByRole('heading', { name: 'No hay tareas con «reunión»' })).toBeVisible();
  await expectAccessible(page);
});

test('NFR-06 a task, its editor and its deletion have no accessibility problems', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await openTask(page, 'Enviar la factura');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Título').fill('');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Escribe un título.')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expectAccessible(page);
});

test('NFR-06 creating a task and its notices have no accessibility problems', async ({ page }) => {
  await register(page, newPerson());
  await writeTask(page, ' ');
  await expect(page.getByText('Escribe un título para crear la tarea.')).toBeVisible();
  await expectAccessible(page);

  await writeTask(page, 'Preparar la demo');
  await expect(page.getByText('Creaste «Preparar la demo»')).toBeVisible();
  await expectAccessible(page);
});

test.describe('when the API does not answer', () => {
  test.use({ expectedError: /Failed to load resource/ });

  test('NFR-06 waiting and failing have no accessibility problems', async ({ page }) => {
    await registerWithTasks(page, TASKS);
    await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
    const { untilReleased, release } = holdAnswer();
    await page.route('**/api/v1/tasks**', async (route) => {
      await untilReleased;
      await route.abort();
    });

    await page.reload();
    await expect(page.getByText('Cargando tus tareas')).toBeAttached();
    await expectAccessible(page);

    release();
    await expect(page.getByRole('heading', { name: 'No se pudieron cargar tus tareas' })).toBeVisible();
    await expectAccessible(page);
  });
});

test('NFR-06 the tasks fit in 320 pixels, which is also a 400 % zoom', async ({ page }) => {
  await registerWithTasks(page, [...TASKS, { title: 'Supercalifragilisticoespialidoso'.repeat(3) }]);
  await page.setViewportSize({ width: 320, height: 480 });
  await expect(page.getByRole('heading', { name: 'Pendientes 2' })).toBeVisible();
  expect(await overflowOf(page)).toBe(0);

  await openTask(page, 'Supercalifragilisticoespialidoso'.repeat(3));
  expect(await overflowOf(page)).toBe(0);

  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Conservar tarea' })).toBeInViewport();
  await page.getByRole('button', { name: 'Conservar tarea' }).click();
  await page.getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByLabel('Título')).toBeFocused();
  expect(await overflowOf(page)).toBe(0);
});

test('NFR-06 the search box fits in 320 pixels', async ({ page }) => {
  await registerWithTasks(page, TASKS);
  await page.setViewportSize({ width: 320, height: 480 });

  await page.getByRole('button', { name: 'Buscar una tarea' }).click();

  await expect(page.getByRole('searchbox')).toBeVisible();
  expect(await overflowOf(page)).toBe(0);
});

const PASTED_ADDRESS = `https://intranet.example.com/${'reporte-de-noviembre-'.repeat(4)}`;

for (const { what, title, width } of [
  { what: 'the longest title', title: LONGEST_TITLE, width: 1280 },
  { what: 'the longest title', title: LONGEST_TITLE, width: 1024 },
  { what: 'a pasted address', title: PASTED_ADDRESS, width: 390 },
  { what: 'a pasted address', title: PASTED_ADDRESS, width: 320 },
]) {
  test(`NFR-06 a notice with ${what} fits in ${width} pixels, with its button`, async ({ page }) => {
    await registerWithTasks(page, [{ title, status: 'in_progress' }]);
    await page.setViewportSize({ width, height: 700 });

    await page.getByRole('button', { name: `Completar ${title}` }).click();
    const text = page.getByText(`Completaste «${title}»`);
    await expect(text).toBeVisible();

    expect(await spillOf(text.locator('..'))).toBe(0);
    expect(await overflowOf(page)).toBe(0);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
  });
}

test('NFR-06 at a 400 % zoom a notice does not cover what has the focus', async ({ page }) => {
  await registerWithTasks(page, [
    { title: 'Pagar la luz', status: 'in_progress' },
    { title: LONGEST_TITLE, status: 'in_progress' },
  ]);
  await page.setViewportSize({ width: 320, height: 256 });

  await page.getByRole('button', { name: `Completar ${LONGEST_TITLE}` }).focus();
  await page.keyboard.press('Space');
  const notice = page.getByText(`Completaste «${LONGEST_TITLE}»`).locator('..');
  await expect(notice).toBeVisible();
  const next = page.getByRole('link', { name: 'Pagar la luz' });
  await expect(next).toBeFocused();

  const [above, focused] = await Promise.all([notice.boundingBox(), next.boundingBox()]);
  expect(focused?.y).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeInViewport({ ratio: 1 });
});

test('NFR-06 a conflict with a pasted address fits in 320 pixels', async ({ page, context }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  await page.setViewportSize({ width: 320, height: 700 });
  await openTask(page, 'Preparar la demo');
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Título').fill('Ensayar la demo');
  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  await otherTab.getByRole('button', { name: 'Editar' }).click();
  await otherTab.getByLabel('Título').fill(PASTED_ADDRESS);
  await otherTab.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(otherTab.getByRole('heading', { name: PASTED_ADDRESS })).toBeVisible();

  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  const text = page.getByText(`Ahora se llama «${PASTED_ADDRESS}».`);
  await expect(text).toBeVisible();

  expect(await spillOf(text.locator('..'))).toBe(0);
  expect(await overflowOf(page)).toBe(0);
});

test('NFR-06 the tasks can be used only with the keyboard', { tag: '@keyboard' }, async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  const start = page.getByRole('button', { name: 'Empezar Preparar la demo' });
  await expect(start).toBeVisible();

  // Del menú de la cuenta se pasa a la búsqueda y de ahí a la tarea.
  await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Buscar una tarea' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(start).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
  // La fila cambió de grupo. El foco sigue en ella, en su enlace: repetir la tecla no la completa sin querer.
  await expect(page.getByRole('link', { name: 'Preparar la demo' })).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Nueva tarea')).toBeFocused();
  await page.keyboard.type('Enviar la factura');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Creaste «Enviar la factura»')).toBeVisible();
  await expect(page.getByLabel('Nueva tarea')).toBeFocused();
});
