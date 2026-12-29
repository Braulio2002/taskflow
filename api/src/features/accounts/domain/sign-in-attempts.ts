/** FR-03: cinco fallos en cinco minutos. El sexto intento ya no se revisa. */
export const MAX_FAILED_ATTEMPTS = 5;
export const ATTEMPTS_WINDOW_MS = 5 * 60 * 1000;

export interface SignInAttempts {
  /** Incluye el intento actual, que se cuenta antes de revisar la contraseña. */
  readonly count: number;
  readonly windowStartedAt: Date;
}

export function areAttemptsExhausted(attempts: SignInAttempts): boolean {
  return attempts.count > MAX_FAILED_ATTEMPTS;
}

export function secondsUntilNextAttempt(attempts: SignInAttempts, now: Date): number {
  const remaining = attempts.windowStartedAt.getTime() + ATTEMPTS_WINDOW_MS - now.getTime();
  return Math.max(1, Math.ceil(remaining / 1000));
}
