import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts abre el puerto y atiende las señales: lo prueba tests/infrastructure/restart.sh con el contenedor real.
      exclude: ['src/**/tests/**', 'src/main.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['{src,tests}/**/*.test.ts'], exclude: ['**/*.integration.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['{src,tests}/**/*.integration.test.ts'],
          globalSetup: ['tests/support/start-postgres.ts', 'tests/support/start-rabbitmq.ts'],
          testTimeout: 15_000,
          // Arrancar la aplicación entera tarda más cuando varias pruebas empiezan a la vez en un equipo cargado.
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
