import type { Page } from '@playwright/test';
import { expect, newPerson, register, signIn, test } from './support/test.ts';

test('FR-01 FR-02 FR-04 a person creates an account, leaves and comes back', async ({ page }) => {
  const person = newPerson();
  await register(page, person);
  await expect(page).toHaveURL('/tasks');

  await page.reload();
  await page.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).click();
  await expect(page.getByText(person.email)).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeFocused();

  await signIn(page, person.email.toUpperCase(), person.phrase);
  await expect(page.getByRole('heading', { name: 'Escribe tu primera tarea' })).toBeVisible();
});

test('FR-03 the sixth wrong attempt has to wait, even with the right password', async ({ page }) => {
  const person = newPerson();
  await register(page, person);
  await page.context().clearCookies();
  await page.goto('/sign-in');

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await signIn(page, person.email, `wrong ${attempt}`);
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
    await expect(page.getByText('El correo o la contraseña no coinciden.')).toBeVisible();
  }
  await signIn(page, person.email, person.phrase);

  await expect(page.getByText('Hubo demasiados intentos. Vuelve a probar en 5 minutos.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ingresar' })).toBeDisabled();
});

test('FR-04 when the session ends, signing in returns to the same page', async ({ page }) => {
  const person = newPerson();
  await register(page, person);
  await page.context().clearCookies();

  await page.goto('/tasks?search=factura');
  await expect(page.getByText('Tu sesión venció. Ingresa otra vez para seguir donde estabas.')).toBeVisible();
  await signIn(page, person.email, person.phrase);

  await expect(page).toHaveURL('/tasks?search=factura');
});

test('FR-04 closing the session in a tab closes it in the others', async ({ page, context }) => {
  await register(page, newPerson());
  const otherTab = await context.newPage();
  await otherTab.goto('/tasks');
  await otherTab.getByRole('button', { name: 'Cuenta de Marisol Quispe' }).click();

  await otherTab.getByRole('button', { name: 'Cerrar sesión' }).click();

  await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
});

test('FR-04 no script can read what keeps the session open', async ({ page, context }) => {
  const answer = page.waitForResponse('**/api/v1/users');
  await register(page, newPerson());
  const response = await answer;
  const { accessToken } = (await response.json()) as { accessToken: string };

  const readable = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      document.cookie,
      history.state,
      location.href,
    ]),
  );
  const [cookie, ...others] = await context.cookies();

  expect(accessToken).not.toBe('');
  expect(readable).not.toContain(accessToken);
  expect(others).toEqual([]);
  expect(readable).not.toContain(cookie?.value);
  expect(cookie).toMatchObject({ httpOnly: true, path: '/api/v1/sessions' });
  // En la respuesta y no en el navegador: el WebKit de Windows dice `None` de todas las cookies.
  expect(await response.headerValue('set-cookie')).toMatch(/;\s*SameSite=Strict(?:;|$)/i);
});

test('FR-04 the back button leaves TaskFlow instead of bouncing', async ({ page }) => {
  await page.goto('/register');
  await page.goto('/tasks');
  await expect(page).toHaveURL('/sign-in?returnTo=%2Ftasks');

  await page.goBack();

  await expect(page).toHaveURL('/register');
});

// Cada navegador dice a su manera que no pudo traer un archivo.
const MISSING_FILE = /imported module|importing a module|loading module|module script|Failed to load resource/i;

/** Abre la página con el código de una versión anterior, que pide un archivo que el servidor ya no tiene. */
async function openWithOldCode(page: Page, address: string): Promise<void> {
  const code = '**/assets/index-*.js';
  await page.route(code, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replaceAll(/RegisterPage-[\w-]+\.js/g, 'RegisterPage-old.js');
    await route.fulfill({ body, contentType: 'text/javascript', headers: { 'cache-control': 'no-store' } });
  });
  await page.goto(address);
  // El 404 lo da el servidor. Si lo simula Playwright, en Firefox se pierde a veces la recarga que sigue.
  await page.unroute(code);
}

test.describe('after publishing a new version', () => {
  test.use({ expectedError: MISSING_FILE });

  test('FR-18 a page whose file is gone opens by itself, and the back button still works', async ({ page }) => {
    await openWithOldCode(page, '/sign-in');
    const oldFile = page.waitForResponse('**/RegisterPage-old.js');

    await page.getByRole('link', { name: 'Crear una cuenta' }).click();
    expect((await oldFile).status()).toBe(404);

    await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
    await expect(page).toHaveURL('/register');
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
  });
});

test.describe('without internet', () => {
  test.use({ expectedError: MISSING_FILE });

  test('FR-18 a page that was never opened says so, and opens when the connection is back', async ({
    page,
    context,
  }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'Ingresa a tu cuenta' })).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('link', { name: 'Crear una cuenta' }).click();
    await expect(page.getByText('No hay conexión con TaskFlow.')).toBeVisible();

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Volver a cargar' }).click();

    await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
  });
});
