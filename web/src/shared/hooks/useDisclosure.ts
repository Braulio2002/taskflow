import { useCallback, useEffect, useRef, useState } from 'react';

/** Un botón que abre y cierra un panel. Se cierra con Escape, al hacer clic afuera o al salir con el teclado. */
export function useDisclosure() {
  const [isOpen, setIsOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const events = new AbortController();
    const { signal } = events;
    const closeFromOutside = ({ target }: Event): void => {
      const isInside = target instanceof Node && container.current?.contains(target) === true;
      if (!isInside) setIsOpen(false);
    };
    document.addEventListener('pointerdown', closeFromOutside, { signal });
    document.addEventListener('focusin', closeFromOutside, { signal });
    document.addEventListener(
      'keydown',
      ({ key }) => {
        if (key !== 'Escape') return;
        setIsOpen(false);
        trigger.current?.focus();
      },
      { signal },
    );
    return () => {
      events.abort();
    };
  }, [isOpen]);

  const toggle = useCallback(() => {
    setIsOpen((wasOpen) => !wasOpen);
  }, []);

  return { isOpen, container, trigger, toggle };
}
