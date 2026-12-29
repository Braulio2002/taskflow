import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  readonly payload?: object;
  readonly headers?: Record<string, string>;
}

/** Lo que responde la API de una tarea. */
export interface TaskView {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly version: number;
}

/** Lo que responde la API de un reporte. Los demás campos dependen de su estado. */
export interface ReportView {
  readonly id: string;
  readonly status: string;
  readonly correlationId: string;
}

/** Una persona con su cuenta recién creada y su token en la mano. */
export class Person {
  readonly id: string;
  readonly accessToken: string;
  readonly #server: FastifyInstance;

  private constructor(server: FastifyInstance, id: string, accessToken: string) {
    this.#server = server;
    this.id = id;
    this.accessToken = accessToken;
  }

  static async signUp(server: FastifyInstance): Promise<Person> {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/users',
      payload: {
        name: 'Marisol Quispe',
        email: `${crypto.randomUUID()}@example.com`,
        password: 'luna sobre el Rimac',
      },
    });
    const { accessToken, user } = response.json<{ accessToken: string; user: { id: string } }>();
    return new Person(server, user.id, accessToken);
  }

  async send(method: Method, path: string, { payload, headers }: RequestOptions = {}): Promise<LightMyRequestResponse> {
    return this.#server.inject({
      method,
      url: `/api/v1${path}`,
      headers: { authorization: `Bearer ${this.accessToken}`, ...headers },
      ...(payload && { payload }),
    });
  }

  async createTask(title: string, options: { description?: string } = {}): Promise<TaskView> {
    const response = await this.send('POST', '/tasks', { payload: { title, ...options } });
    return response.json<TaskView>();
  }

  /** Lleva una tarea por los pasos que se le digan, de uno en uno. */
  async moveTask(id: string, ...statuses: readonly string[]): Promise<void> {
    for (const status of statuses) await this.send('PUT', `/tasks/${id}/status`, { payload: { status } });
  }

  async requestReport(timeZone = 'America/Lima'): Promise<ReportView> {
    return (await this.send('POST', '/reports', { payload: { timeZone } })).json<ReportView>();
  }

  async getReport(id: string): Promise<ReportView> {
    return (await this.send('GET', `/reports/${id}`)).json<ReportView>();
  }
}
