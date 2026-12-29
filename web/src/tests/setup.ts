import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { api } from './api.ts';

// jsdom no la trae. Es la función del navegador que deja un error en la consola.
vi.stubGlobal('reportError', vi.fn());

beforeAll(() => {
  // Una petición que la prueba no esperaba es un error, no una advertencia.
  api.listen({ onUnhandledFrame: 'error' });
});

afterEach(() => {
  cleanup();
  api.resetHandlers();
  localStorage.clear();
  sessionStorage.clear();
});

afterAll(() => {
  api.close();
});
