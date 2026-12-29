import { HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';

/** La API de mentira. Cada prueba dice qué responde, y `contract.test.ts` revisa que esas respuestas sean posibles. */
export const api = setupServer();

/** Una respuesta que espera a que la prueba la suelte, para mirar lo que se ve mientras tanto. */
export function holdAnswer() {
  let release = (): void => undefined;
  const untilReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { untilReleased, release };
}

export const marisol = {
  id: '019a5b1e-6c7d-7e8f-9a0b-1c2d3e4f5a6b',
  name: 'Marisol Quispe',
  email: 'marisol.quispe@example.com',
};

export const correlationId = '7f3a91c2-0d4e-4b6a-8c1f-5e2d3a4b5c6d';

export function sessionOf(user: typeof marisol) {
  return { accessToken: 'access-token', expiresIn: 900, user };
}

interface ProblemOptions {
  readonly errors?: readonly { field: string; code: string }[];
  readonly retryAfter?: number;
}

export function problemBody(status: number, code: string, errors?: ProblemOptions['errors']) {
  const type = `urn:taskflow:problem:${code.toLowerCase().replaceAll('_', '-')}`;
  return { type, title: 'Problem', status, code, correlationId, ...(errors && { errors }) };
}

export function problem(status: number, code: string, { errors, retryAfter }: ProblemOptions = {}) {
  const headers = retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) };
  return HttpResponse.json(problemBody(status, code, errors), { status, headers });
}
