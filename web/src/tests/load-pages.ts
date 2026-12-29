import type { RouteObject } from 'react-router';

/**
 * Trae las páginas diferidas antes de la primera prueba. En un equipo cargado, compilarlas tarda más de lo que una
 * prueba espera por un texto, y siempre fallaría la primera de cada archivo.
 */
export async function loadPages(routes: readonly RouteObject[]): Promise<void> {
  await Promise.all(routes.map(async ({ lazy }) => (typeof lazy === 'function' ? lazy() : undefined)));
}
