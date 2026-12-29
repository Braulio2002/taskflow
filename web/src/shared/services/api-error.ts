export interface FieldProblem {
  readonly field: string;
  readonly code: string;
}

/** Todo lo que puede salir mal al pedir algo a la API. */
export type ApiFailure =
  | { readonly kind: 'no-connection' }
  | { readonly kind: 'timeout'; readonly correlationId: string }
  /** La respuesta llegó, pero no tiene la forma acordada. */
  | { readonly kind: 'unexpected-response'; readonly correlationId: string }
  | {
      readonly kind: 'problem';
      readonly status: number;
      readonly code: string;
      readonly correlationId: string;
      readonly fields: readonly FieldProblem[];
      readonly retryAfterSeconds: number;
    };

export class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(failure.kind === 'problem' ? failure.code : failure.kind);
    this.name = 'ApiError';
    this.failure = failure;
  }

  /** Los campos que la API rechazó. */
  get fields(): readonly FieldProblem[] {
    return this.failure.kind === 'problem' ? this.failure.fields : [];
  }

  get retryAfterSeconds(): number {
    return this.failure.kind === 'problem' ? this.failure.retryAfterSeconds : 0;
  }

  /** Falló la conexión o el servidor: repetir la petición puede salir bien. */
  get isTemporary(): boolean {
    const { failure } = this;
    return (
      failure.kind === 'no-connection' ||
      failure.kind === 'timeout' ||
      (failure.kind === 'problem' && failure.status >= 500)
    );
  }

  /** ¿Respondió la API con este código? */
  is(code: string): boolean {
    return this.failure.kind === 'problem' && this.failure.code === code;
  }
}

/** ¿Falló la conexión? Si lo que no llegó es un archivo de la propia web, el error es otro y lo sabe el navegador. */
export function isConnectionLost(error: unknown): boolean {
  return error instanceof ApiError ? error.failure.kind === 'no-connection' : !navigator.onLine;
}
