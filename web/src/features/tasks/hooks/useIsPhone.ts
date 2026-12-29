import { useSyncExternalStore } from 'react';

/** El mismo ancho en el que los estilos pasan a una sola columna. */
const PHONE = '(width <= 860px)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/** En el celular una tarea es una página propia; en una pantalla ancha se ve al lado de la lista. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches);
}
