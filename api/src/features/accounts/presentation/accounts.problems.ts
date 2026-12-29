import type { ProblemDefinition } from '../../../core/http/problem.ts';
import type { AccountsError } from '../domain/accounts.errors.ts';

/** Con qué responde cada error de esta feature. Si se agrega uno y falta aquí, no compila. */
export const accountsProblems = {
  EMAIL_ALREADY_REGISTERED: { status: 409, title: 'An account with this email already exists' },
  INVALID_CREDENTIALS: { status: 401, title: 'The email and the password do not match' },
  SESSION_ENDED: { status: 401, title: 'The session has ended' },
  TOO_MANY_ATTEMPTS: { status: 429, title: 'Too many failed attempts' },
} as const satisfies Record<AccountsError['code'], ProblemDefinition>;
