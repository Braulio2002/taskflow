import type { Page, TestInfo } from '@playwright/test';
import { registerWithTasks } from './support/tasks.ts';
import { expect, test } from './support/test.ts';

/**
 * El teléfono y la red 4G lenta con que Lighthouse 13 mide en móvil, aplicados de verdad en el navegador: sus valores de
 * `mobileSlow4G` para DevTools (core/config/constants.js y Lantern, Constants.js).
 */
const NETWORK = {
  offline: false,
  latency: 150 * 3.75,
  // En bytes por segundo: 1.6 Mbps de bajada y 750 kbps de subida, con el 90 % que de verdad se aprovecha.
  downloadThroughput: Math.floor((1.6 * 1024 * 0.9 * 1024) / 8),
  uploadThroughput: Math.floor((750 * 0.9 * 1024) / 8),
};
const CPU_SLOWDOWN = 4;

/**
 * La meta de 2.5 s se mide con Lighthouse, que carga la página sin demoras y calcula cuánto tardaría en esa red. Aquí
 * cada petición espera de verdad y el LCP sale mayor, así que este es un tope para que no empeore: a partir de 4 s, Core
 * Web Vitals lo considera malo.
 */
const LIMITS = { lcpMs: 4000, cls: 0.1 };

/** El ruido del equipo solo suma tiempo, así que de tres cargas vale la más rápida. */
const LOADS = 3;

declare global {
  interface Window {
    loadingMetrics: { lcpMs: number; cls: number };
  }
}

// La API de LCP y la simulación por CDP son de Chromium. El proyecto del teléfono repetiría la misma medida.
test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'Only the chromium project measures');

// Grabar la traza mientras se mide también ocupa el procesador.
test.use({ trace: 'off' });

/** Convierte la página en un teléfono lento sin nada guardado, que anota cuánto tarda en pintar y cuánto se mueve. */
async function becomeSlowPhone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.loadingMetrics = { lcpMs: 0, cls: 0 };
    new PerformanceObserver((list) => {
      for (const { startTime } of list.getEntries()) window.loadingMetrics.lcpMs = startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const shift of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        // Se suman todos. CLS toma el peor grupo, así que la suma nunca da menos.
        if (!shift.hadRecentInput) window.loadingMetrics.cls += shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.setViewportSize({ width: 412, height: 823 });
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Network.enable');
  await devtools.send('Network.setCacheDisabled', { cacheDisabled: true });
  await devtools.send('Network.emulateNetworkConditions', NETWORK);
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
}

async function load(page: Page, address: string, content: string) {
  await page.goto(address, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: content })).toBeVisible();

  return page.evaluate(async () => {
    await document.fonts.ready;
    // Dos cuadros más, para que lleguen los avisos de lo último que se pintó.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return { ...window.loadingMetrics, firstByteMs: navigation?.responseStart ?? 0 };
  });
}

/** Carga la dirección varias veces y se queda con el menor tiempo y el mayor salto. */
async function measure(page: Page, testInfo: TestInfo, address: string, content: string) {
  await becomeSlowPhone(page);
  const loads: Awaited<ReturnType<typeof load>>[] = [];
  while (loads.length < LOADS) loads.push(await load(page, address, content));

  const lcpMs = Math.min(...loads.map((metrics) => metrics.lcpMs));
  const cls = Math.max(...loads.map((metrics) => metrics.cls));
  testInfo.annotations.push({ type: 'metrics', description: `LCP ${Math.round(lcpMs)} ms, CLS ${cls.toFixed(3)}` });
  return { lcpMs, cls, firstByteMs: Math.min(...loads.map((metrics) => metrics.firstByteMs)) };
}

function expectNoRegression({ lcpMs, cls, firstByteMs }: Awaited<ReturnType<typeof measure>>): void {
  // Sin la demora de la red, la medida no probaría nada.
  expect(firstByteMs).toBeGreaterThanOrEqual(NETWORK.latency);
  expect(lcpMs).toBeGreaterThan(0);
  expect(lcpMs, 'Largest Contentful Paint in milliseconds').toBeLessThan(LIMITS.lcpMs);
  expect(cls, 'Cumulative Layout Shift').toBeLessThan(LIMITS.cls);
}

test('NFR-05 on a slow phone the sign-in page does not get slower nor jump', async ({ page }, testInfo) => {
  expectNoRegression(await measure(page, testInfo, '/sign-in', 'Ingresa a tu cuenta'));
});

test('NFR-05 on a slow phone the page of the tasks does not get slower nor jump', async ({ page }, testInfo) => {
  await registerWithTasks(page, [
    { title: 'Pagar la luz', status: 'completed' },
    { title: 'Preparar la demo', description: 'Con los datos de noviembre.', status: 'in_progress' },
    { title: 'Enviar la factura' },
    { title: 'Llamar al proveedor' },
  ]);

  expectNoRegression(await measure(page, testInfo, '/tasks', 'En curso 1'));
});
