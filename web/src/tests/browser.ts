import { vi } from 'vitest';

const PHONE_WIDTH = 390;
const DESKTOP_WIDTH = 1280;

/** Cambia el ancho de la ventana, como al girar un equipo o al achicarla. */
function resizeTo(width: number): void {
  window.innerWidth = width;
  window.dispatchEvent(new Event('resize'));
}

/** Un celular angosto: se ve la lista o la tarea. */
export function showOnPhone(): void {
  resizeTo(PHONE_WIDTH);
}

/** Una pantalla en la que caben la lista y la tarea. Así empieza cada prueba. */
export function showOnDesktop(): void {
  resizeTo(DESKTOP_WIDTH);
}

/** Lo que la web usa del navegador y jsdom no trae. */
export function completeBrowser(): void {
  // La función con la que el navegador deja un error en la consola.
  vi.stubGlobal('reportError', vi.fn());
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('matchMedia', matchWidth);
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn();
  URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.showModal = openDialog;
  HTMLDialogElement.prototype.close = closeDialog;
}

/** Solo entiende `(width <= …px)`, que es lo único que pregunta el código. */
function matchWidth(query: string) {
  const limit = Number(/^\(width <= (\d+)px\)$/.exec(query)?.[1]);
  return {
    get matches() {
      return window.innerWidth <= limit;
    },
    addEventListener: (_type: 'change', listener: () => void) => {
      window.addEventListener('resize', listener);
    },
    removeEventListener: (_type: 'change', listener: () => void) => {
      window.removeEventListener('resize', listener);
    },
  };
}

/** Quién tenía el foco al abrir cada diálogo: al cerrarse vuelve ahí. */
const openers = new WeakMap<HTMLDialogElement, Element | null>();

function openDialog(this: HTMLDialogElement): void {
  openers.set(this, document.activeElement);
  this.open = true;
}

function closeDialog(this: HTMLDialogElement): void {
  this.open = false;
  const opener = openers.get(this);
  if (opener instanceof HTMLElement) opener.focus();
}
