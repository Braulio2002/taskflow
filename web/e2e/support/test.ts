import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import { reopenWhenStalled } from './stalled-pages.ts';

export interface Person {
  readonly name: string;
  readonly email: string;
  readonly phrase: string;
}

export function newPerson(): Person {
  return { name: 'Marisol Quispe', email: `marisol.${randomUUID()}@example.com`, phrase: `frase ${randomUUID()}` };
}

interface Fixtures {
  /** El error que la prueba provoca a propósito, y que la página deja en la consola. */
  readonly expectedError: RegExp | undefined;
  /** Falla la prueba si la página dejó un error en la consola, incluida una violación de la política de contenido. */
  readonly cleanConsole: undefined;
  /** La página de otra persona, en un navegador que no comparte la sesión. */
  readonly anotherPage: Page;
}

export const test = base.extend<Fixtures>({
  context: async ({ context, browserName }, provide, testInfo) => {
    if (browserName === 'webkit') {
      context.on('page', (page) => {
        reopenWhenStalled(page, testInfo);
      });
    }
    await provide(context);
  },
  anotherPage: async ({ browser, browserName }, provide, testInfo) => {
    const anotherContext = await browser.newContext();
    const page = await anotherContext.newPage();
    if (browserName === 'webkit') reopenWhenStalled(page, testInfo);
    await provide(page);
    await anotherContext.close();
  },
  expectedError: [undefined, { option: true }],
  cleanConsole: [
    async ({ context, expectedError }, use) => {
      const errors: string[] = [];
      // De todas las pestañas, no solo de la primera.
      context.on('weberror', (webError) => errors.push(webError.error().message));
      context.on('console', (message) => {
        // El navegador anota solo cada respuesta 4xx. Son parte de lo que se prueba.
        const isRejectedRequest = /^Failed to load resource: .* status of 4\d\d/.test(message.text());
        if (message.type() === 'error' && !isRejectedRequest) errors.push(message.text());
      });
      await use(undefined);
      expect(errors.filter((message) => expectedError?.test(message) !== true)).toEqual([]);
    },
    { auto: true },
  ],
});

/** Retiene una respuesta hasta que la prueba la suelte, para mirar lo que se ve mientras tanto. */
export function holdAnswer() {
  let release = (): void => undefined;
  const untilReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { untilReleased, release };
}

export async function sendRegistration(page: Page, person: Person): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Nombre').fill(person.name);
  await page.getByLabel('Correo').fill(person.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(person.phrase);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
}

export async function register(page: Page, person: Person): Promise<void> {
  await sendRegistration(page, person);
  await expect(page.getByRole('heading', { name: 'Escribe tu primera tarea' })).toBeVisible();
}

export async function signIn(page: Page, email: string, phrase: string): Promise<void> {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(phrase);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

export { expect } from '@playwright/test';
