const FIRST_DELAY_MS = 200;
const MAX_DELAY_MS = 5000;

/** Cuánto esperar entre intentos: el doble cada vez, con un tope. */
export class Backoff {
  #failures = 0;

  get failures(): number {
    return this.#failures;
  }

  /** La mitad de la espera es al azar, para que varias copias no vuelvan todas en el mismo instante. */
  next(): number {
    const delay = Math.min(FIRST_DELAY_MS * 2 ** this.#failures, MAX_DELAY_MS);
    this.#failures += 1;
    return Math.round(delay / 2 + Math.random() * (delay / 2));
  }

  reset(): void {
    this.#failures = 0;
  }
}

/** Espera, o vuelve enseguida si mientras tanto se pide parar. */
export function pause(milliseconds: number, stopping: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (stopping.aborted) {
      resolve();
      return;
    }
    const finish = (): void => {
      clearTimeout(timer);
      stopping.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    stopping.addEventListener('abort', finish);
  });
}
