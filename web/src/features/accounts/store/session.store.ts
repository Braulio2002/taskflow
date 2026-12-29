import { ApiError } from '../../../shared/services/api-error.ts';
import type { OpenSession } from '../schemas/session.schema.ts';
import { renewSession } from '../services/accounts.service.ts';
import { sessionMarker } from './session-marker.ts';

type Session =
  | ({ readonly status: 'signed-in' } & OpenSession)
  | { readonly status: 'signed-out'; readonly reason: 'never-opened' | 'closed' | 'expired' };

/** Quién está usando TaskFlow en esta pestaña. El permiso para pedir sus datos vive solo aquí, en memoria (ADR 0008). */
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

  open(session: OpenSession): void {
    sessionMarker.write(session.user.id);
    this.#replace(Promise.resolve({ status: 'signed-in', ...session }));
  }

  /**
   * Pide un permiso nuevo cuando la API ya no acepta el que se usó. De varias peticiones rechazadas a la vez, solo la
   * primera lo pide y las demás esperan el mismo. Si sigue siendo la misma persona, en la pantalla no cambia nada.
   */
  async renew(rejectedToken: string): Promise<Session> {
    const known = this.current();
    const before = await known;
    const isOutdated = before.status === 'signed-in' && before.accessToken === rejectedToken;
    if (!isOutdated || this.#session !== known) return this.current();

    this.#session = undefined;
    const renewed = await this.current();
    if (renewed.status === 'signed-out' || renewed.user.id !== before.user.id) this.#notify();
    return renewed;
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
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}

async function resume(): Promise<Session> {
  const userId = sessionMarker.read();
  if (userId === null) return { status: 'signed-out', reason: 'never-opened' };
  if (sessionMarker.isExpired()) return { status: 'signed-out', reason: 'expired' };
  try {
    return { status: 'signed-in', ...(await renewSession()) };
  } catch (error) {
    // Solo la API puede dar por terminada una sesión. Quedarse sin internet no la cierra.
    if (!(error instanceof ApiError && error.is('SESSION_ENDED'))) throw error;
    // Mientras tanto, otra pestaña pudo ingresar: esa anotación ya no es la de esta sesión.
    if (sessionMarker.read() === userId) sessionMarker.expire();
    return { status: 'signed-out', reason: 'expired' };
  }
}

export const sessionStore = new SessionStore();
