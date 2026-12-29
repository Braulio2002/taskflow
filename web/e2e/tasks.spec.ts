import { registerWithTasks, writeTask } from './support/tasks.ts';
import { expect, newPerson, register, test } from './support/test.ts';

test('FR-05 FR-08 a person writes a task, starts it, completes it and changes their mind', async ({ page }) => {
  await register(page, newPerson());

  await writeTask(page, 'Preparar la demo');
  await expect(page.getByText('Creaste «Preparar la demo»')).toBeVisible();
  await page.getByRole('button', { name: 'Empezar Preparar la demo' }).click();
  await page.getByRole('button', { name: 'Completar Preparar la demo' }).click();
  await expect(page.getByText('Completaste «Preparar la demo»')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Completar Preparar la demo' })).toBeVisible();
});

test.describe('when the answer does not arrive', () => {
  test.use({ expectedError: /Failed to load resource/ });

  test('FR-05 sending the same task again does not create it twice', async ({ page }) => {
    await register(page, newPerson());
    await page.route(
      '**/api/v1/tasks',
      async (route) => {
        // La API la crea, pero quien la escribió no se entera.
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );

    await writeTask(page, 'Preparar la demo');
    await expect(page.getByText('No se creó la tarea.')).toBeVisible();
    await expect(page.getByLabel('Nueva tarea')).toHaveValue('Preparar la demo');
    await page.getByRole('button', { name: 'Crear tarea' }).click();

    await expect(page.getByText('Creaste «Preparar la demo»')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pendientes 1' })).toBeVisible();
  });

  test('FR-18 a change that was not saved says so, and can be tried again', async ({ page }) => {
    await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
    await page.route('**/status', async (route) => route.abort(), { times: 1 });

    await page.getByRole('button', { name: 'Empezar Preparar la demo' }).click();
    await expect(page.getByText('No se guardó. Sigue pendiente.')).toBeVisible();
    await page.getByRole('button', { name: 'Reintentar' }).click();

    await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
    await expect(page.getByText('No se guardó. Sigue pendiente.')).toBeHidden();
  });
});

test('FR-06 a search lives in its address, so it can be reloaded and shared', async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Enviar la factura' }, { title: 'Preparar la demo' }]);

  await page.getByRole('button', { name: 'Buscar una tarea' }).click();
  await page.getByLabel('Texto que buscas').fill('FACTURA');
  await expect(page).toHaveURL('/tasks?search=FACTURA');
  await expect(page.getByRole('heading', { name: 'Pendientes 1' })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Texto que buscas')).toHaveValue('FACTURA');
  await expect(page.getByRole('link', { name: 'Enviar la factura' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Preparar la demo' })).toBeHidden();
});

test('FR-07 on a phone a task is its own page, and going back returns to its row', async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Enviar la factura' }, { title: 'Preparar la demo' }]);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole('link', { name: 'Enviar la factura' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Enviar la factura' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Preparar la demo' })).toBeHidden();

  await page.goBack();
  await expect(page.getByRole('link', { name: 'Enviar la factura' })).toBeFocused();
});

test('FR-09 what another tab saved is not lost, and neither is what is being written', async ({ page, context }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  await page.getByRole('link', { name: 'Preparar la demo' }).click();
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Título').fill('Ensayar la demo');

  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  await otherTab.getByRole('button', { name: 'Editar' }).click();
  await otherTab.getByLabel('Título').fill('Preparar la demo del jueves');
  await otherTab.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(otherTab.getByRole('heading', { name: 'Preparar la demo del jueves' })).toBeVisible();

  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Ahora se llama «Preparar la demo del jueves».')).toBeVisible();
  await expect(page.getByLabel('Título')).toHaveValue('Ensayar la demo');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('heading', { name: 'Ensayar la demo' })).toBeVisible();
  await otherTab.reload();
  await expect(otherTab.getByRole('heading', { name: 'Ensayar la demo' })).toBeVisible();
});

test('FR-09 turning a tablet while editing loses nothing', async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Descripción').fill('Con los datos de');

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.getByRole('heading', { level: 1, name: 'Editar tarea' })).toBeVisible();
  await page.keyboard.type(' noviembre');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole('heading', { level: 2, name: 'Editar tarea' })).toBeVisible();
  await page.keyboard.type(' y diciembre');

  await expect(page.getByLabel('Descripción')).toHaveValue('Con los datos de noviembre y diciembre');
});

test('FR-10 a task is deleted only after confirming it', async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Enviar la factura' }, { title: 'Preparar la demo' }]);
  await page.getByRole('link', { name: 'Enviar la factura' }).click();
  await expect(page.getByRole('heading', { name: 'Enviar la factura' })).toBeVisible();
  const openDialog = page.getByRole('button', { name: 'Eliminar', exact: true });

  await openDialog.click();
  await expect(page.getByRole('button', { name: 'Conservar tarea' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(openDialog).toBeFocused();

  await openDialog.click();
  await page.getByRole('button', { name: 'Eliminar tarea' }).click();
  await expect(page.getByText('Eliminaste «Enviar la factura»')).toBeVisible();
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Pendientes 1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Enviar la factura' })).toBeHidden();
});

test("FR-11 the address of another person's task opens nothing", async ({ page, browser }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  await page.getByRole('link', { name: 'Preparar la demo' }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/);
  const { pathname } = new URL(page.url());

  const anotherBrowser = await browser.newContext();
  const anotherPage = await anotherBrowser.newPage();
  await register(anotherPage, newPerson());
  await anotherPage.goto(pathname);

  await expect(anotherPage.getByRole('heading', { name: 'Esta página no existe' })).toBeVisible();
  await anotherBrowser.close();
});

test('FR-04 a permission that expires while working is renewed without anyone noticing', async ({ page }) => {
  await registerWithTasks(page, [{ title: 'Preparar la demo' }]);
  await page.route(
    '**/status',
    async (route) => {
      const headers = { ...route.request().headers(), authorization: 'Bearer expired' };
      await route.continue({ headers });
    },
    { times: 1 },
  );

  await page.getByRole('button', { name: 'Empezar Preparar la demo' }).click();

  await expect(page.getByRole('heading', { name: 'En curso 1' })).toBeVisible();
});
