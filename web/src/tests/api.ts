import { HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';

/** La API de mentira. Cada prueba dice qué responde. */
export const api = setupServer();

export const correlationId = '7f3a91c2-0d4e-4b6a-8c1f-5e2d3a4b5c6d';

interface ProblemOptions {
  readonly errors?: readonly { field: string; code: string }[];
  readonly retryAfter?: number;
}

function problemBody(status: number, code: string, errors?: ProblemOptions['errors']) {
  const type = `urn:taskflow:problem:${code.toLowerCase().replaceAll('_', '-')}`;
  return { type, title: 'Problem', status, code, correlationId, ...(errors && { errors }) };
}

export function problem(status: number, code: string, { errors, retryAfter }: ProblemOptions = {}) {
  const headers = retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) };
  return HttpResponse.json(problemBody(status, code, errors), { status, headers });
}
