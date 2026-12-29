import { createContext } from 'react';

/** Dónde se escriben los avisos: una región para lo que salió bien y otra para lo que falló. */
export const noticeRegions = createContext<Readonly<Record<'success' | 'error', HTMLElement | null>>>({
  success: null,
  error: null,
});
