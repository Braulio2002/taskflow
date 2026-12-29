import type { Branded } from '../../../shared/domain/branded.ts';
import type { Parsed } from '../../../shared/domain/parsed.ts';
import { countCodePoints, normalizeText } from '../../../shared/domain/text.ts';
import { isCommonPassword } from './common-password.ts';

/** Una contraseña que ya cumple las reglas de una cuenta nueva. */
export type NewPassword = Branded<string, 'NewPassword'>;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** Pide largo y no símbolos: es lo que recomienda NIST SP 800-63B, y evita «Password1!». */
export function parseNewPassword(
  text: string,
): Parsed<NewPassword, 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_TOO_COMMON'> {
  // Una misma contraseña escrita en dos teclados puede llegar con las tildes separadas o unidas.
  const password = normalizeText(text);
  const length = countCodePoints(password);
  if (length < PASSWORD_MIN_LENGTH) return { ok: false, code: 'PASSWORD_TOO_SHORT' };
  if (length > PASSWORD_MAX_LENGTH) return { ok: false, code: 'PASSWORD_TOO_LONG' };
  if (isCommonPassword(password)) return { ok: false, code: 'PASSWORD_TOO_COMMON' };
  return { ok: true, value: password as NewPassword };
}
