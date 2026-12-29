import { z } from 'zod';
import { parsedText } from '../../../core/http/parsed-text.ts';
import type { GrantedSession } from '../application/session-granter.ts';
import { EMAIL_MAX_LENGTH, parseEmail } from '../domain/email.ts';
import { parseNewPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../domain/password.ts';
import { NAME_MAX_LENGTH, parsePersonName } from '../domain/person-name.ts';

const email = parsedText(parseEmail, {
  description: 'No distingue mayúsculas',
  maxLength: EMAIL_MAX_LENGTH,
  example: 'marisol.quispe@example.com',
});

export const registerUserBody = z
  .strictObject({
    name: parsedText(parsePersonName, {
      description: 'Se cuenta en puntos de código',
      minLength: 1,
      maxLength: NAME_MAX_LENGTH,
      example: 'Marisol Quispe',
    }),
    email,
    password: parsedText(parseNewPassword, {
      description: 'Sin reglas de símbolos. Rechaza las más comunes',
      minLength: PASSWORD_MIN_LENGTH,
      maxLength: PASSWORD_MAX_LENGTH,
    }),
  })
  .meta({ id: 'NewUser' });

export const signInBody = z
  .strictObject({
    email,
    // Aquí no se aplican las reglas de una contraseña nueva: solo un tope, para no calcular textos enormes.
    password: z
      .string()
      .min(1, 'PASSWORD_REQUIRED')
      .max(PASSWORD_MAX_LENGTH * 4, 'PASSWORD_TOO_LONG'),
  })
  .meta({ id: 'Credentials' });

export const sessionResponse = z
  .object({
    accessToken: z.string().meta({ description: 'JWT que se envía en `Authorization: Bearer`' }),
    expiresIn: z.int().min(0).meta({ description: 'Segundos de vida del token', example: 900 }),
    user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }),
  })
  .meta({ id: 'Session' });

export function toSessionResponse({ user, accessToken }: GrantedSession): z.infer<typeof sessionResponse> {
  return {
    accessToken: accessToken.value,
    expiresIn: accessToken.expiresInSeconds,
    user: { id: user.id, name: user.name, email: user.email },
  };
}
