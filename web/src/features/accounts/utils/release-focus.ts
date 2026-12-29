/**
 * El foco va al primer campo con error, y así el lector de pantalla lo lee. Pero si ya estaba ahí, porque se envió con
 * Enter, recibirlo otra vez no avisa nada. Se suelta antes para que vuelva a llegar.
 */
export function releaseFocus(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
