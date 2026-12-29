import { useEffect, useRef } from 'react';
import { isFocusLost } from '../focus/page-focus.ts';

/** Para el control que abre algo que ocupa su lugar o lo tapa: al cerrarlo, el foco vuelve a él. */
export function useReturnFocus(isOpen: boolean) {
  const control = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(isOpen);

  useEffect(() => {
    if (wasOpen.current && !isOpen && isFocusLost()) control.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  return control;
}
