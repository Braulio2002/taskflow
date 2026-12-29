/**
 * El foco va al primer campo con error, y así el lector de pantalla lo lee. Pero si ya estaba ahí, porque se envió con
 * Enter, recibirlo otra vez no avisa nada. Se suelta antes para que vuelva a llegar.
 */
export function releaseFocus(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** El control que tenía el foco ya no está en la página, y quien usa el teclado quedaría al principio de todo. */
export function isFocusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/** La persona está llenando un formulario que sigue en la página. */
export function isFocusInForm(): boolean {
  return document.activeElement !== null && document.activeElement.closest('form') !== null;
}

/** El título de la página nunca se va: es donde seguir cuando no queda nada más cerca. */
export function focusPageTitle(): void {
  document.querySelector('h1')?.focus();
}
