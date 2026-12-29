/** Un error que el negocio espera. El código es estable: la web lo convierte en un mensaje para la persona. */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  /** Si tiene sentido volver a intentar más tarde, cuánto hay que esperar. */
  readonly retryAfterSeconds?: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
