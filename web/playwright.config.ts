import { defineConfig, devices } from '@playwright/test';

/** Un teléfono no tiene tabulador, y Safari solo salta a enlaces y botones si la persona lo activa en su equipo. */
const withoutTabKey = { grepInvert: /@keyboard/ };

/** Prueba el sistema en marcha: docker compose up --build --detach */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Ingresar y registrarse tienen un límite por segundo, y aquí todo sale de la misma dirección.
  workers: 2,
  // Abrir un navegador por primera vez en un equipo cargado toma casi medio minuto.
  timeout: 60_000,
  reporter: process.env.CI === undefined ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.TASKFLOW_URL ?? 'http://localhost:8080',
    locale: 'es-PE',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', ...withoutTabKey, use: devices['Desktop Safari'] },
    { name: 'phone', ...withoutTabKey, use: devices['Pixel 7'] },
  ],
});
