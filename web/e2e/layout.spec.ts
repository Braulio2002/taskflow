import type { Locator, Page } from '@playwright/test';
import { overflowOf } from './support/accessibility.ts';
import { showReport } from './support/reports.ts';
import { LONGEST_TITLE, registerWithTasks, writeTask } from './support/tasks.ts';
import { expect, newPerson, register, test } from './support/test.ts';

const FULL_LIST = Array.from({ length: 14 }, (_, index) => ({ title: `Revisar el pedido ${index + 1}` }));

const LARGE_MONITORS = [
  { width: 2560, height: 1305 },
  { width: 3840, height: 2025 },
];

/** Lo que dejan libre las barras del navegador y del sistema en laptops y monitores comunes. */
const COMPUTERS = [
  { width: 1280, height: 585 },
  { width: 1366, height: 633 },
  { width: 1600, height: 765 },
  { width: 1920, height: 945 },
  { width: 3440, height: 1305 },
  ...LARGE_MONITORS,
];

const windowOf = (page: Page): Locator => page.locator('.window');
const createBar = (page: Page): Locator => page.getByRole('form', { name: 'Crear tarea' });
const pageTitle = (page: Page): Locator => page.getByRole('heading', { level: 1 });
const firstTask = (page: Page): Locator => page.getByRole('main').getByRole('link', { name: 'Pagar la luz' });

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  return locator.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return { left, right, top, bottom };
  });
}

/** Cuánto se sale una caja de otra por el lado que más se sale. Entre navegadores difiere menos de un píxel. */
const outsideOf = (holder: Box, { left, right, top, bottom }: Box): number =>
  Math.floor(Math.max(holder.left - left, right - holder.right, holder.top - top, bottom - holder.bottom));

/** En la pantalla caben la ventana y lo que flota sobre ella, nada se sale por los lados y la página no se desplaza. */
async function expectWindowToFit(page: Page, floating: readonly Locator[] = []): Promise<void> {
  const screen = await page.evaluate(() => {
    window.scrollTo(1000, 1000);
    const [left, top] = [window.scrollX, window.scrollY];
    return { left, top, right: window.innerWidth, bottom: window.innerHeight };
  });
  expect(screen).toMatchObject({ left: 0, top: 0 });
  expect(await overflowOf(page)).toBe(0);
  for (const part of [windowOf(page), ...floating]) expect(outsideOf(screen, await boxOf(part))).toBeLessThanOrEqual(0);
}

/** La ventana no recorta ninguna de estas partes. */
async function expectInWindow(page: Page, parts: readonly Locator[]): Promise<void> {
  const holder = await boxOf(windowOf(page));
  for (const part of parts) expect(outsideOf(holder, await boxOf(part))).toBeLessThanOrEqual(0);
}

/** Dónde empiezan las letras del primer renglón. La caja empieza antes, con el aire del renglón. */
const lettersTopOf = async (locator: Locator): Promise<number> =>
  locator.evaluate((element) => {
    const { fontSize, lineHeight } = getComputedStyle(element);
    return element.getBoundingClientRect().top + (parseFloat(lineHeight) - parseFloat(fontSize)) / 2;
  });

/** El ancho de las letras en la pantalla, que crece igual que su tamaño. */
async function lettersWidthOf(locator: Locator): Promise<number> {
  await expect(locator).toBeVisible();
  return locator.evaluate((element) => {
    const letters = document.createRange();
    letters.selectNodeContents(element);
    return letters.getBoundingClientRect().width;
  });
}

for (const { width, height } of COMPUTERS) {
  test(`NFR-06 the access screens fit in ${width} × ${height}`, async ({ page }) => {
    const picture = page.getByText('Cada bloque es una tarea.');
    await page.setViewportSize({ width, height });

    await page.goto('/sign-in');
    await expect(pageTitle(page)).toBeVisible();
    await expectWindowToFit(page);
    await expectInWindow(page, [pageTitle(page), page.getByRole('link', { name: 'Crear una cuenta' }), picture]);

    await page.getByRole('link', { name: 'Crear una cuenta' }).click();
    await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
    await expectWindowToFit(page);
    await expectInWindow(page, [pageTitle(page), page.getByRole('link', { name: 'Ingresar' }), picture]);
  });

  test(`NFR-06 the tasks and the report fit in ${width} × ${height}`, async ({ page }) => {
    await registerWithTasks(page, FULL_LIST);
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('main').getByRole('link', { name: /^Revisar el pedido/ })).not.toHaveCount(0);
    await expectWindowToFit(page, [createBar(page)]);

    await page.getByLabel('Nueva tarea').fill('Enviar la factura');
    await expect(page.getByLabel('Descripción, opcional')).toBeVisible();
    await expectWindowToFit(page, [createBar(page)]);

    await showReport(page, 'long');
    await page.getByRole('link', { name: 'Reporte', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Cómo se generó' })).toBeVisible();
    await expectWindowToFit(page);
  });
}

for (const { width, height } of LARGE_MONITORS) {
  test(`the window takes at least 75 % of the width in ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });

    await page.goto('/sign-in');
    await expect(pageTitle(page)).toBeVisible();
    const access = await boxOf(windowOf(page));
    await register(page, newPerson());
    const tasks = await boxOf(windowOf(page));

    expect((access.right - access.left) / width).toBeGreaterThanOrEqual(0.75);
    expect((tasks.right - tasks.left) / width).toBeGreaterThanOrEqual(0.75);
  });

  test(`NFR-06 what opens over the page fits in ${width} × ${height}`, async ({ page }) => {
    await registerWithTasks(page, [{ title: 'Pagar la luz' }]);
    await page.setViewportSize({ width, height });

    await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).click();
    await expectInWindow(page, [page.getByRole('button', { name: 'Cerrar sesión' })]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    await expectWindowToFit(page, [page.getByRole('alertdialog')]);
  });
}

/** Ampliar con Ctrl y + deja una pantalla más chica, y ahí la interfaz deja de crecer por su cuenta. */
for (const { width, height, zoom, what, textOf } of [
  { width: 2560, height: 1305, zoom: 3, what: 'a task', textOf: firstTask },
  { width: 2560, height: 1305, zoom: 4, what: 'a title', textOf: pageTitle },
  { width: 3840, height: 2025, zoom: 5, what: 'a task', textOf: firstTask },
  { width: 3840, height: 2025, zoom: 5, what: 'a title', textOf: pageTitle },
]) {
  test(`NFR-06 in ${width} × ${height} ${what} is twice as large at ${zoom * 100} %`, async ({ page }) => {
    await registerWithTasks(page, [{ title: 'Pagar la luz' }]);
    await page.setViewportSize({ width, height });
    const before = await lettersWidthOf(textOf(page));

    await page.setViewportSize({ width: Math.round(width / zoom), height: Math.round(height / zoom) });

    await expect(page.getByRole('complementary')).toBeHidden();
    expect(((await lettersWidthOf(textOf(page))) * zoom) / before).toBeGreaterThanOrEqual(2);
  });
}

for (const width of [768, 1720]) {
  test(`FR-14 in ${width} pixels the numbers of a report are next to their names`, async ({ page }) => {
    await register(page, newPerson());
    await showReport(page, 'long');
    await page.setViewportSize({ width, height: 880 });
    await page.getByRole('link', { name: 'Reporte', exact: true }).click();
    const progress = page.getByRole('region', { name: 'Avance' });

    const [name, number] = await Promise.all([
      boxOf(progress.getByText('Completadas', { exact: true })),
      boxOf(progress.getByRole('definition').first()),
    ]);

    expect(Math.round(number.right - name.left)).toBeLessThanOrEqual(200);
  });
}

for (const width of [320, 390, 440]) {
  test(`FR-14 on a phone of ${width} pixels the numbers of a report reach the margin`, async ({ page }) => {
    await register(page, newPerson());
    await showReport(page, 'long');
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('link', { name: 'Reporte', exact: true }).click();

    const number = await boxOf(page.getByRole('region', { name: 'Avance' }).getByRole('definition').first());
    // Sin la barra de desplazamiento, que en algunos navegadores ocupa lugar.
    const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);

    expect(Math.round(number.right)).toBe(pageWidth - 20);
  });
}

for (const { width, height } of [
  { width: 861, height: 700 },
  { width: 1280, height: 585 },
  { width: 1440, height: 900 },
  { width: 2560, height: 1305 },
]) {
  test(`NFR-06 the longest notice does not cover a title in ${width} × ${height}`, async ({ page }) => {
    await registerWithTasks(page, [{ title: 'Pagar la luz' }, { title: LONGEST_TITLE, status: 'in_progress' }]);
    await page.setViewportSize({ width, height });
    const titles = [pageTitle(page), page.getByRole('heading', { level: 2, name: LONGEST_TITLE })];
    const before = await Promise.all(titles.map(lettersTopOf));

    await page.getByRole('button', { name: 'Completar tarea' }).click();
    const notice = await boxOf(page.getByText(`Completaste «${LONGEST_TITLE}»`).locator('..'));

    const after = await Promise.all(titles.map(lettersTopOf));
    expect(after).toEqual(before);
    expect(notice.top).toBeGreaterThanOrEqual(0);
    expect(Math.min(...after)).toBeGreaterThan(notice.bottom);
    expect(await overflowOf(page)).toBe(0);
  });
}

/** A una tarea con dos renglones de título y cuatro de descripción le entran todos sus datos y botones. */
for (const { width, height } of [
  { width: 1280, height: 585 },
  { width: 1366, height: 633 },
  { width: 1440, height: 741 },
]) {
  test(`a task with all its buttons fits next to the list in ${width} × ${height}`, async ({ page }) => {
    const description =
      'Armar el ambiente con datos de prueba, repasar el recorrido completo y dejar listo un respaldo en video.';
    await registerWithTasks(page, [
      { title: 'Pagar la luz', status: 'completed' },
      { title: 'Preparar la demo para el cliente', description, status: 'in_progress' },
    ]);
    await page.setViewportSize({ width, height });

    await expect(page.getByRole('complementary').getByText('Tu promedio')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Eliminar', exact: true })).toBeVisible();
    const hidden = await page
      .locator('.pane--side .pane__scroll')
      .evaluate((pane) => pane.scrollHeight - pane.clientHeight);
    expect(hidden).toBe(0);
  });
}

test('NFR-06 in a browser window that is very low the page scrolls to the button of the account', async ({ page }) => {
  await register(page, newPerson());
  await page.setViewportSize({ width: 1366, height: 245 });

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });

  const account = page.getByRole('button', { name: 'Cuenta de Marisol Quispe' });
  await expectInWindow(page, [account]);
  await expect(account).toBeInViewport({ ratio: 1 });
});

test('NFR-06 at the end of the list the last task is not under the bar', async ({ page }) => {
  await registerWithTasks(page, FULL_LIST);
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.getByRole('link', { name: 'Ver las 14' }).click();
  await expect(page.getByRole('link', { name: /^Revisar el pedido/ })).toHaveCount(14);

  await page.getByRole('main').hover();
  await page.mouse.wheel(0, 5000);

  const last = page.getByRole('link', { name: 'Ver todas las tareas' });
  await expect(async () => {
    const [end, bar] = await Promise.all([boxOf(last), boxOf(createBar(page))]);
    expect(end.bottom).toBeLessThanOrEqual(bar.top);
  }).toPass();
});

test.describe('without connection', () => {
  test.use({ expectedError: /Failed to load resource(?!.* status of \d)/ });

  test('NFR-06 the bar that failed fits in 1280 × 585', async ({ page }) => {
    await register(page, newPerson());
    await page.setViewportSize({ width: 1280, height: 585 });
    await page.route('**/api/v1/tasks', async (route) => route.abort(), { times: 1 });

    await writeTask(page, 'Enviar la factura');

    await expect(page.getByText('No se creó la tarea.')).toBeVisible();
    await expectWindowToFit(page, [createBar(page)]);
  });

  test('NFR-06 what has the focus is covered neither by that bar nor by a notice', async ({ page }) => {
    await registerWithTasks(page, FULL_LIST);
    await page.setViewportSize({ width: 1024, height: 500 });
    await page.getByRole('link', { name: 'Ver las 14' }).click();
    const rows = page.getByRole('link', { name: /^Revisar el pedido/ });
    await expect(rows).toHaveCount(14);
    await page.route('**/api/v1/tasks', async (route) => route.abort(), { times: 1 });
    await writeTask(page, 'Enviar la factura');
    await expect(page.getByText('No se creó la tarea.')).toBeVisible();
    await page.route('**/status', async (route) => route.abort());
    await page.getByRole('button', { name: 'Empezar tarea' }).click();
    const notice = page.getByText('No se guardó. Sigue pendiente.').locator('..');
    const limits = { top: (await boxOf(notice)).bottom, bottom: (await boxOf(createBar(page))).top };

    const focused: Box[] = [];
    for (const row of [...(await rows.all()), ...(await rows.all()).toReversed()]) {
      await row.focus();
      focused.push(await boxOf(row));
    }

    expect(focused.filter(({ top, bottom }) => top < limits.top || bottom > limits.bottom)).toEqual([]);
    await expect(notice).toBeVisible();
  });
});
