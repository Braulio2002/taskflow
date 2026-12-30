import type { Page } from '@playwright/test';
import { expect, holdAnswer, newPerson, register, test } from './support/test.ts';

const PHONE_IMAGE = 'blue-waves-phone';
const PHONE_CUBES = new RegExp(PHONE_IMAGE);
const COMPUTER_CUBES = /blue-waves-(?!phone)/;
const PHONE = { width: 390, height: 844 };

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

for (const { width, height, image, kind } of [
  { ...PHONE, image: PHONE_CUBES, kind: 'phone' },
  { width: 768, height: 1024, image: PHONE_CUBES, kind: 'phone' },
  { width: 1280, height: 800, image: COMPUTER_CUBES, kind: 'computer' },
]) {
  test(`NFR-05 in ${width} pixels every screen has the ${kind} cubes and downloads no others`, async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.setViewportSize({ width, height });

    await expectBehindEveryScreen(page, image);

    const images = requested.filter((url) => url.includes('blue-waves'));
    expect(images).not.toEqual([]);
    expect(images.filter((url) => !image.test(url))).toEqual([]);
  });
}

test('the computer cubes start at 861 pixels', async ({ page }) => {
  const body = page.locator('body');
  await page.setViewportSize({ width: 860, height: 800 });
  await page.goto('/sign-in');
  await expect(body).toHaveCSS('background-image', PHONE_CUBES);

  await page.setViewportSize({ width: 861, height: 800 });

  await expect(body).toHaveCSS('background-image', COMPUTER_CUBES);
});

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
    return {
      bar: themes.map(({ content }) => painted(content)),
      page: [painted(getComputedStyle(document.body).backgroundColor)],
    };
  });

for (const width of [390, 1280]) {
  test(`the bar of the system has the colour of the page in ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();

    const { bar, page: background } = await colorsOf(page);

    expect(bar).toEqual(background);
  });
}

/** Lo que se ve de los cubos sobre la hoja blanca. Entre navegadores difiere menos de un píxel. */
const cubesAbove = async (page: Page, sheet: string): Promise<number> => {
  const holder = page.locator(sheet);
  await expect(holder).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(holder).toHaveCSS('border-top-left-radius', '26px');
  await expect(holder).toHaveCSS('border-top-right-radius', '26px');
  return holder.evaluate((element) => Math.round(element.getBoundingClientRect().top + window.scrollY));
};

test.describe('on a phone the white sheet starts below the cubes, as in the design', () => {
  for (const { height, cubes } of [
    { height: 667, cubes: 92 },
    { height: 844, cubes: 204 },
    { height: 956, cubes: 220 },
  ]) {
    test(`FR-01 in the access screens of ${height} pixels, after ${cubes}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height });

      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
      expect(await cubesAbove(page, '.window')).toBe(cubes);

      await page.getByRole('link', { name: 'Crear una cuenta' }).click();
      await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
      expect(await cubesAbove(page, '.window')).toBe(cubes);
    });
  }

  test('FR-07 in the tasks and the report, after the header', async ({ page }) => {
    await page.setViewportSize(PHONE);

    await register(page, newPerson());
    expect(await cubesAbove(page, '.tasks')).toBe(70);

    await page.getByRole('link', { name: 'Reporte', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Generar reporte' })).toBeVisible();
    expect(await cubesAbove(page, '.report')).toBe(70);
  });

  test('FR-18 while the session is checked, in the same place as the tasks later', async ({ page }) => {
    const { untilReleased, release } = holdAnswer();
    await page.setViewportSize(PHONE);
    await register(page, newPerson());
    await page.route('**/api/v1/sessions/current/tokens', async (route) => {
      await untilReleased;
      await route.continue();
    });

    await page.reload();
    await expect(page.getByText('Abriendo TaskFlow')).toBeAttached();
    expect(await cubesAbove(page, '.window')).toBe(70);

    release();
    await expect(page.getByRole('heading', { name: 'Escribe tu primera tarea' })).toBeVisible();
    expect(await cubesAbove(page, '.tasks')).toBe(70);
  });
});

test.describe('when something does not arrive', () => {
  test.use({ expectedError: /no-connection|Failed to load resource|error loading|net::ERR|dynamically imported/i });

  for (const { address, cubes } of [
    { address: '/', cubes: 204 },
    { address: '/sign-in', cubes: 204 },
    { address: '/register', cubes: 204 },
    { address: '/tasks', cubes: 70 },
    { address: '/report', cubes: 70 },
  ]) {
    test(`NFR-05 on a phone the sheet of ${address} is in its place before the code`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await page.route('**/assets/*.js', async (route) => route.abort());

      await page.goto(address);

      const sheet = await page.locator('#root').evaluate((root) => {
        const { height, marginTop, backgroundColor } = getComputedStyle(root, '::before');
        return { top: root.getBoundingClientRect().top, height, marginTop, backgroundColor };
      });
      expect(sheet).toEqual({
        top: 0,
        height: `${PHONE.height - cubes}px`,
        marginTop: `${cubes}px`,
        backgroundColor: 'rgb(255, 255, 255)',
      });
    });
  }

  test('NFR-06 on a phone the message of a failure is on the sheet', async ({ page }) => {
    await register(page, newPerson());
    await page.setViewportSize(PHONE);
    await page.route('**/api/v1/sessions/current/tokens', async (route) => route.abort());

    await page.reload();

    await expect(page.getByRole('heading', { name: 'No se pudo abrir esta página' })).toBeVisible();
    expect(await cubesAbove(page, '.window')).toBe(70);
  });
});
