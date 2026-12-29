import { ApiError } from '../../../shared/services/api-error.ts';
import { renewSession } from '../services/accounts.service.ts';
import type { User } from '../types/user.ts';
import { sessionMarker } from './session-marker.ts';

type Session =
  | { readonly status: 'signed-in'; readonly user: User }
  | { readonly status: 'signed-out'; readonly reason: 'never-opened' | 'closed' | 'expired' };

/** Quién está usando TaskFlow en esta pestaña. */
export class SessionStore {
  readonly #listeners = new Set<() => void>();
  #session: Promise<Session> | undefined;

  /**
   * La primera vez recupera la sesión con la cookie, y quienes preguntan mientras tanto esperan esa misma respuesta.
   * Si no hubo conexión falla sin cerrar la sesión, y la próxima llamada vuelve a intentar.
   */
  current(): Promise<Session> {
    if (this.#session !== undefined) return this.#session;
    const attempt = resume();
    this.#session = attempt;
    attempt.catch(() => {
      if (this.#session === attempt) this.#session = undefined;
    });
    return attempt;
  }

  open(user: User): void {
    sessionMarker.write(user.id);
    this.#replace(Promise.resolve({ status: 'signed-in', user }));
  }

  close(): void {
    sessionMarker.clear();
    this.#replace(Promise.resolve({ status: 'signed-out', reason: 'closed' }));
  }

  /** Olvida lo que sabía: a quien pregunte después le responde la API. */
  refresh(): void {
    this.#replace(undefined);
  }

  /** Avisa que la sesión cambió, en esta pestaña o en otra. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Devuelve cómo dejar de escuchar. */
  followOtherTabs(): () => void {
    return sessionMarker.onChangeFromAnotherTab(() => {
      if (sessionMarker.read() === null) this.close();
      else this.refresh();
    });
  }

  #replace(session: Promise<Session> | undefined): void {
    this.#session = session;
    for (const listener of this.#listeners) listener();
  }
}

async function resume(): Promise<Session> {
  const userId = sessionMarker.read();
  if (userId === null) return { status: 'signed-out', reason: 'never-opened' };
  if (sessionMarker.isExpired()) return { status: 'signed-out', reason: 'expired' };
  try {
    return { status: 'signed-in', user: await renewSession() };
  } catch (error) {
    // Solo la API puede dar por terminada una sesión. Quedarse sin internet no la cierra.
    if (!(error instanceof ApiError && error.is('SESSION_ENDED'))) throw error;
    // Mientras tanto, otra pestaña pudo ingresar: esa anotación ya no es la de esta sesión.
    if (sessionMarker.read() === userId) sessionMarker.expire();
    return { status: 'signed-out', reason: 'expired' };
  }
}

export const sessionStore = new SessionStore();
