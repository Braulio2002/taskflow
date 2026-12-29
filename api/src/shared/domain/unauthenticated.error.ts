import { DomainError } from './domain-error.ts';

/** Falta el token, no sirve, o su cuenta ya no existe. */
export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED';

  constructor() {
    super('A valid access token is required');
  }
}
