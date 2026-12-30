import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';
import { preloadPages } from './vite.preload-pages.ts';

// Las horas que se ven dependen de la zona del equipo. Las pruebas usan siempre la misma, también en CI.
process.env.TZ = 'America/Lima';

export default defineConfig({
  plugins: [
    react(),
    // Los íconos heredan el tamaño y el color del texto. Son adorno: lo que dicen está escrito al lado.
    svgr({ svgrOptions: { icon: true, svgProps: { 'aria-hidden': 'true' } } }),
    preloadPages(),
  ],
  build: {
    // Un archivo incrustado como `data:` chocaría con la política de contenido, que solo admite archivos propios.
    assetsInlineLimit: 0,
    // La letra, los íconos y las librerías piden que su licencia viaje con ellas. Se lee en /licenses.txt.
    license: { fileName: 'licenses.txt' },
  },
  server: {
    // En desarrollo la API es la del sistema en Docker: docker compose up --build
    proxy: { '/api': 'http://localhost:8080' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    // Más de lo que espera una sola búsqueda en pantalla (src/tests/setup.ts): si no, falla antes de decir qué faltó.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // main.tsx solo monta la aplicación en la página: lo recorren las pruebas de extremo a extremo.
      exclude: ['src/**/tests/**', 'src/app/main.tsx'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
