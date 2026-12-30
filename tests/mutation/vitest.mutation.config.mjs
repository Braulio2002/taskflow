import { defineConfig } from 'vitest/config';

// Solo las pruebas sin base ni cola: se repiten con cada error que Stryker pone a propósito.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], exclude: ['**/*.integration.test.ts'] },
});
