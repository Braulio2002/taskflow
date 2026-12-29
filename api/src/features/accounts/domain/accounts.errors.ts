import { DomainError } from '../../../shared/domain/domain-error.ts';

export class EmailAlreadyRegisteredError extends DomainError {
  readonly code = 'EMAIL_ALREADY_REGISTERED';

  constructor() {
    super('An account with this email already exists');
  }
}

/** Vale para un correo que no existe y para una contraseña equivocada: quien prueba no sabe cuál de los dos falló. */
export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';

  constructor() {
    super('The email and the password do not match');
  }
}

export class TooManyAttemptsError extends DomainError {
  readonly code = 'TOO_MANY_ATTEMPTS';
  override readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Too many failed attempts');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** La sesión venció, se cerró o nunca existió. */
export class SessionEndedError extends DomainError {
  readonly code = 'SESSION_ENDED';

  constructor() {
    super('The session has ended');
  }
}

export type AccountsError =
  EmailAlreadyRegisteredError | InvalidCredentialsError | TooManyAttemptsError | SessionEndedError;
