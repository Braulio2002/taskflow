import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';

export type Email = Branded<string, 'Email'>;

export const EMAIL_MAX_LENGTH = 254;

// Solo ASCII: dos letras que se ven iguales en alfabetos distintos no pueden dar dos cuentas distintas.
const EMAIL_FORMAT = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/** El correo se guarda siempre en minúsculas, así que «Ana@…» y «ana@…» son la misma cuenta. */
export function parseEmail(text: string): Parsed<Email, 'EMAIL_INVALID'> {
  const email = text.trim().toLowerCase();
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_FORMAT.test(email)) {
    return { ok: false, code: 'EMAIL_INVALID' };
  }
  return { ok: true, value: email as Email };
}
