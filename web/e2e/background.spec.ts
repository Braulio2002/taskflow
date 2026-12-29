import type { Page } from '@playwright/test';
import { expect, newPerson, register, test } from './support/test.ts';

const IMAGE = 'blue-waves';
const CUBES = new RegExp(IMAGE);
const WITHOUT_CUBES = /^none$/;

/** Pasa por las pantallas y comprueba qué hay detrás de cada una. */
async function expectBehindEveryScreen(page: Page, image: RegExp): Promise<void> {
  const body = page.locator('body');

  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
  await expect(body).toHaveCSS('background-image', image);
  await page.getByRole('link', { name: 'Crear una cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
  await expect(body).toHaveCSS('background-image', image);

  await register(page, newPerson());
  await expect(body).toHaveCSS('background-image', image);
  await page.getByRole('link', { name: 'Reporte', exact: true }).click();
  // Hasta que llega la respuesta: Safari anota como error una petición que se deja a medias.
  await expect(page.getByRole('button', { name: 'Generar reporte' })).toBeVisible();
  await expect(body).toHaveCSS('background-image', image);

  await page.goto('/unknown');
  await expect(page.getByRole('heading', { name: 'Esta página no existe' })).toBeVisible();
  await expect(body).toHaveCSS('background-image', image);
}

/** El color de la barra del sistema y el del fondo de la página, como los pinta el navegador. */
const colorsOf = async (page: Page) =>
  page.evaluate(() => {
    const paint = document.createElement('canvas').getContext('2d');
    const painted = (color: string): readonly number[] => {
      if (paint === null) throw new Error('The browser cannot paint the colour');
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const themes = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const applied = themes.filter(({ media }) => matchMedia(media).matches);
    return {
      bar: applied.map(({ content }) => painted(content)),
      page: [painted(getComputedStyle(document.body).backgroundColor)],
    };
  });

test('on a computer the cubes are behind every screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  await expectBehindEveryScreen(page, CUBES);
});

for (const width of [390, 768]) {
  test(`NFR-05 in ${width} pixels no screen has the cubes, and their image is not downloaded`, async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.setViewportSize({ width, height: 844 });

    await expectBehindEveryScreen(page, WITHOUT_CUBES);

    expect(requested.filter((url) => url.includes(IMAGE))).toEqual([]);
  });
}

test('the cubes start at 861 pixels', async ({ page }) => {
  const body = page.locator('body');
  await page.setViewportSize({ width: 860, height: 800 });
  await page.goto('/sign-in');
  await expect(body).toHaveCSS('background-image', WITHOUT_CUBES);

  await page.setViewportSize({ width: 861, height: 800 });

  await expect(body).toHaveCSS('background-image', CUBES);
});

for (const width of [390, 1280]) {
  test(`the bar of the system has the colour of the page in ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });

    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
    const access = await colorsOf(page);
    await register(page, newPerson());
    const tasks = await colorsOf(page);

    expect(access.bar).toEqual(access.page);
    expect(tasks.bar).toEqual(tasks.page);
  });
}

test.describe('when the API does not answer', () => {
  test.use({ expectedError: /no-connection|Failed to load resource/ });

  test('on a phone the bar of the system has the colour of the message', async ({ page }) => {
    await register(page, newPerson());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/sessions/current/tokens', async (route) => route.abort());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'No se pudo abrir esta página' })).toBeVisible();

    const { bar, page: background } = await colorsOf(page);

    expect(bar).toEqual([[255, 255, 255, 255]]);
    expect(background).toEqual(bar);
  });
});
