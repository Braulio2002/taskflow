import { errors, type Page, type TestInfo } from '@playwright/test';

/** Una página abre en menos de 3 segundos, también en un equipo cargado. */
const timeout = 15_000;

/**
 * WebKit, el motor de Safari, a veces no abre la primera página de una pestaña en Linux. Con la cabecera
 * Cross-Origin-Opener-Policy cambia de proceso al recibirla, y en un equipo cargado un mensaje que llega tarde cancela
 * la carga: https://bugs.webkit.org/show_bug.cgi?id=325840
 *
 * La cabecera protege a quien usa TaskFlow, así que se queda. Aquí se repite, una vez, solo esa primera apertura, y solo
 * si la pestaña sigue en blanco: un archivo de TaskFlow que no llega hace fallar la prueba. Cada repetición sale en el
 * registro. Se quita cuando Playwright traiga un WebKit corregido.
 */
export function reopenWhenStalled(page: Page, testInfo: TestInfo): void {
  const goto = page.goto.bind(page);

  page.goto = async (url, options) => {
    page.goto = goto;
    try {
      return await goto(url, { timeout, ...options });
    } catch (error) {
      if (!(error instanceof errors.TimeoutError) || page.url() !== 'about:blank') throw error;
      process.stderr.write(`WebKit did not open ${url}, trying again: «${testInfo.title}»\n`);
      return goto(url, options);
    }
  };
}
