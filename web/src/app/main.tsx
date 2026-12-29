import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import * as z from 'zod/mini';
import '@fontsource-variable/instrument-sans/wght.css';
import '../styles/global.css';
import { App } from './App.tsx';
import { reloadOnMissingChunk } from './reload-on-missing-chunk.ts';
import { routes } from './router.tsx';

// Zod compila sus esquemas con `new Function`, y la política de contenido no lo permite.
z.config({ jitless: true });

const router = createBrowserRouter(routes);

reloadOnMissingChunk(router, () => {
  window.location.reload();
});

const root = document.getElementById('root');
if (root === null) throw new Error('The page has no #root element');

createRoot(root).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
