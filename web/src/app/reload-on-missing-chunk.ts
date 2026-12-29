import type { DataRouter } from 'react-router';

const KEY = 'taskflow.reloaded-at';
const ONCE_EVERY_MS = 10_000;

/**
 * Al publicar una versión nueva, una pestaña abierta puede pedir un archivo que ya no existe.
 * Se vuelve a cargar una sola vez. El error sigue su camino: si aun así falta, lo muestra la página.
 * Sin conexión no se recarga: el navegador cambiaría TaskFlow por su propia página de error.
 */
export function reloadOnMissingChunk(router: DataRouter, reload: () => void): () => void {
  const handle = (): void => {
    if (!navigator.onLine) return;
    const lastReload = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - lastReload < ONCE_EVERY_MS) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    whenIdle(router, reload);
  };
  window.addEventListener('vite:preloadError', handle);
  return () => {
    window.removeEventListener('vite:preloadError', handle);
  };
}

/** Si se iba a otra página, espera a que la dirección ya sea la de esa: recargar la anterior obligaría a repetir el clic. */
function whenIdle(router: DataRouter, action: () => void): void {
  if (router.state.navigation.state === 'idle') {
    action();
    return;
  }
  const unsubscribe = router.subscribe(({ navigation }) => {
    if (navigation.state !== 'idle') return;
    unsubscribe();
    action();
  });
}
