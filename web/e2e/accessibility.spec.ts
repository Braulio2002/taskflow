import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, newPerson, register, test } from './support/test.ts';

/** WCAG 2.2 AA, hasta donde una herramienta puede comprobarlo. */
async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
}

test('NFR-06 the access pages have no accessibility problems, with and without errors', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Crear una cuenta' }).click();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Escribe tu nombre.')).toBeVisible();
  await expectAccessible(page);
});

test('NFR-06 the tasks page has no accessibility problems, with the menu open too', async ({ page }) => {
  await register(page, newPerson());
  await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).click();
  await expectAccessible(page);

  await page.goto('/nothing-here');
  await expect(page.getByRole('heading', { name: 'Esta página no existe' })).toBeVisible();
  await expectAccessible(page);
});

test('NFR-06 each page is announced when arriving, but the first one does not take the focus', async ({ page }) => {
  await page.goto('/sign-in');
  const signInTitle = page.getByRole('heading', { name: 'Ingresa a tu cuenta' });
  await expect(signInTitle).toBeVisible();
  await expect(signInTitle).not.toBeFocused();

  await page.getByRole('link', { name: 'Crear una cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeFocused();
  await page.goBack();
  await expect(signInTitle).toBeFocused();
});

test.describe('when the API does not answer', () => {
  test.use({ expectedError: /no-connection|Failed to load resource/ });

  test('NFR-06 the message can be read on a phone', async ({ page }) => {
    await register(page, newPerson());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/sessions/current/tokens', async (route) => route.abort());
    await page.reload();
    await expect(page.getByRole('heading', { name: 'No se pudo abrir esta página' })).toBeVisible();
    await expect(page.getByRole('main')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expectAccessible(page);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('NFR-06 it says what is missing, on a background where it can be read', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('noscript p')).toHaveText(/^TaskFlow necesita JavaScript para funcionar/);
    await expect(page.locator('noscript')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  });
});

test('NFR-06 everything fits in 320 pixels, which is also a 400 % zoom', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  await page.goto('/register');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Escribe tu nombre.')).toBeVisible();
  expect(await overflow()).toBe(0);

  await register(page, newPerson());
  expect(await overflow()).toBe(0);
});

test('NFR-06 it can be used only with the keyboard', { tag: '@keyboard' }, async ({ page }) => {
  const person = newPerson();
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();

  await page.keyboard.press('Tab');
  await page.keyboard.type(person.name);
  await page.keyboard.press('Tab');
  await page.keyboard.type(person.email);
  await page.keyboard.press('Tab');
  await page.keyboard.type(person.phrase);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/tasks');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Cuenta de Marisol Quispe' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeFocused();
});
