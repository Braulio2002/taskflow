import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { api } from './api.ts';
import { completeBrowser, showOnDesktop } from './browser.ts';

completeBrowser();
// En un equipo cargado, dibujar una página completa pasa del segundo que se espera siempre.
configure({ asyncUtilTimeout: 5000 });

beforeAll(() => {
  // Una petición que la prueba no esperaba es un error, no una advertencia.
  api.listen({ onUnhandledFrame: 'error' });
});

afterEach(() => {
  cleanup();
  api.resetHandlers();
  localStorage.clear();
  sessionStorage.clear();
  showOnDesktop();
});

afterAll(() => {
  api.close();
});
