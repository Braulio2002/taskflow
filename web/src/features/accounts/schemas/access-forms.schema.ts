import * as z from 'zod/mini';
import { countCharacters, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../model/password.rules.ts';
import { describeFieldProblem } from '../utils/describe-field-problem.ts';

const NAME_MAX_LENGTH = 80;
const EMAIL_MAX_LENGTH = 254;
/** Al ingresar no se cuentan las reglas de una contraseña nueva: solo el tope que pone la API. */
const TYPED_PASSWORD_MAX_LENGTH = 512;
const EMAIL_FORMAT = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

/** Una regla de un campo. Si no se cumple, el campo muestra el texto de ese código y no se revisan las siguientes. */
function rule(code: string, isValid: (value: string) => boolean) {
  return z.refine<string>(isValid, {
    error: ({ input }) => describeFieldProblem(code, typeof input === 'string' ? input : ''),
    abort: true,
  });
}

const isWritten = (value: string): boolean => value !== '';

const personName = z.string().check(
  z.trim(),
  rule('NAME_REQUIRED', isWritten),
  rule('NAME_TOO_LONG', (value) => countCharacters(value) <= NAME_MAX_LENGTH),
);
const email = z.string().check(
  z.trim(),
  rule('EMAIL_INVALID', (value) => value.length <= EMAIL_MAX_LENGTH && EMAIL_FORMAT.test(value)),
);
const currentPassword = z.string().check(
  rule('PASSWORD_REQUIRED', isWritten),
  rule('PASSWORD_TOO_LONG', (value) => value.length <= TYPED_PASSWORD_MAX_LENGTH),
);
const newPassword = z.string().check(
  rule('PASSWORD_TOO_SHORT', (value) => countCharacters(value) >= PASSWORD_MIN_LENGTH),
  rule('PASSWORD_TOO_LONG', (value) => countCharacters(value) <= PASSWORD_MAX_LENGTH),
);

export const signInSchema = z.object({ email, password: currentPassword });

/** Adelanta los errores más comunes. La API revisa todo otra vez, y solo ella sabe qué contraseñas son conocidas. */
export const registrationSchema = z.object({ name: personName, email, password: newPassword });

export type Credentials = z.infer<typeof signInSchema>;
export type Registration = z.infer<typeof registrationSchema>;
