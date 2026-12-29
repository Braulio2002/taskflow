import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GrantedSession } from '../application/session-granter.ts';

/** El navegador la envía solo a las rutas de la sesión, y ningún script la puede leer. */
export class RefreshCookie {
  readonly #name: string;
  readonly #options: { path: string; httpOnly: true; sameSite: 'strict'; secure: boolean };

  constructor(isSecure: boolean) {
    // Con el prefijo `__Secure-` el navegador rechaza la cookie si no llegó por HTTPS.
    this.#name = isSecure ? '__Secure-taskflow_refresh' : 'taskflow_refresh';
    this.#options = { path: '/api/v1/sessions', httpOnly: true, sameSite: 'strict', secure: isSecure };
  }

  read(request: FastifyRequest): string | undefined {
    return request.cookies[this.#name];
  }

  write(reply: FastifyReply, { value, expiresAt }: GrantedSession['refreshToken']): void {
    void reply.setCookie(this.#name, value, { ...this.#options, expires: expiresAt });
  }

  clear(reply: FastifyReply): void {
    void reply.clearCookie(this.#name, this.#options);
  }
}
