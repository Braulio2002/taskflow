const KEY = 'taskflow.session';
const EXPIRED = 'expired';

/**
 * Deja anotado en el navegador de quién es la sesión: solo su identificador, nunca un token.
 * Sirve para no preguntarle a la API cuando nadie ingresó, y para que las demás pestañas se enteren de un cambio.
 * Si la sesión venció, lo dice en lugar de borrarse: no es lo mismo que cerrarla, y cada pestaña guarda su página.
 */
export const sessionMarker = {
  read: (): string | null => localStorage.getItem(KEY),

  write(userId: string): void {
    localStorage.setItem(KEY, userId);
  },

  clear(): void {
    localStorage.removeItem(KEY);
  },

  expire(): void {
    localStorage.setItem(KEY, EXPIRED);
  },

  isExpired: (): boolean => localStorage.getItem(KEY) === EXPIRED,

  /** Avisa cuando otra pestaña ingresa, cambia de cuenta o cierra la sesión. */
  onChangeFromAnotherTab(listener: () => void): () => void {
    const handle = ({ key }: StorageEvent): void => {
      const isEverythingCleared = key === null;
      if (key === KEY || isEverythingCleared) listener();
    };
    window.addEventListener('storage', handle);
    return () => {
      window.removeEventListener('storage', handle);
    };
  },
};
