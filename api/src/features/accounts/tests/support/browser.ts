import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

export interface NewAccount {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

let created = 0;

/** Una persona distinta en cada llamada: así ninguna prueba depende de lo que dejó otra. */
export function newAccount(): NewAccount {
  created += 1;
  return {
    name: 'Marisol Quispe',
    email: `marisol.${String(created)}.${crypto.randomUUID()}@example.com`,
    password: 'luna sobre el Rimac',
  };
}

/** Lo que hace un navegador con la API: guarda la cookie que recibe y la envía de vuelta. */
export class Browser {
  cookie = '';
  readonly #server: FastifyInstance;
  readonly #address: string;

  constructor(server: FastifyInstance, address = '203.0.113.7') {
    this.#server = server;
    this.#address = address;
  }

  /** El valor de la cookie, sin su nombre. */
  get refreshToken(): string {
    return this.cookie.split('=')[1] ?? '';
  }

  async register(account: object): Promise<LightMyRequestResponse> {
    return this.#send('POST', '/api/v1/users', { payload: account });
  }

  async signIn({ email, password }: Pick<NewAccount, 'email' | 'password'>): Promise<LightMyRequestResponse> {
    return this.#send('POST', '/api/v1/sessions', { payload: { email, password } });
  }

  async renew(headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }): Promise<LightMyRequestResponse> {
    return this.#send('POST', '/api/v1/sessions/current/tokens', { headers });
  }

  async signOut(
    headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' },
  ): Promise<LightMyRequestResponse> {
    return this.#send('DELETE', '/api/v1/sessions/current', { headers });
  }

  async #send(
    method: 'POST' | 'DELETE',
    url: string,
    { payload, headers = {} }: { payload?: object; headers?: Record<string, string> },
  ): Promise<LightMyRequestResponse> {
    const response = await this.#server.inject({
      method,
      url,
      // La petición llega desde el proxy, que informa la dirección de la persona.
      remoteAddress: '172.20.0.3',
      headers: { 'x-forwarded-for': this.#address, ...(this.cookie && { cookie: this.cookie }), ...headers },
      ...(payload && { payload }),
    });
    const [cookie] = response.cookies;
    if (cookie) this.cookie = cookie.value && `${cookie.name}=${cookie.value}`;
    return response;
  }
}
