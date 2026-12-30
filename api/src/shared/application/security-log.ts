/** Un hecho que alguien querrá revisar después de un incidente. Nunca lleva correos, contraseñas ni tokens. */
export interface SecurityEvent {
  readonly event:
    | 'account.registered'
    | 'account.deleted'
    | 'sign-in.succeeded'
    | 'sign-in.failed'
    | 'sign-in.blocked'
    | 'session.closed'
    | 'session.token-reused'
    | 'access-token.rejected'
    | 'request.cross-site-rejected';
  readonly userId?: string;
  readonly sessionId?: string;
}

export interface SecurityLog {
  record(event: SecurityEvent): void;
}
