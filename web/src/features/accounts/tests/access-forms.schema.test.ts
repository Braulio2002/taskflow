import { expect, test } from 'vitest';
import { registrationSchema, signInSchema } from '../schemas/access-forms.schema.ts';

const registration = {
  name: 'Marisol Quispe',
  email: 'marisol.quispe@example.com',
  password: 'una frase larga y propia',
};
const credentials = { email: registration.email, password: registration.password };

// Los mismos límites que pone la API: rechazar aquí algo que ella acepta dejaría a alguien afuera.
test.each([
  ['a name of 80', { name: 'ñ'.repeat(80) }, true],
  ['a name of 80 emojis', { name: '🙂'.repeat(80) }, true],
  ['a name of 81', { name: 'ñ'.repeat(81) }, false],
  ['a name with only spaces', { name: '   ' }, false],
  ['an email of 254', { email: `${'a'.repeat(242)}@example.com` }, true],
  ['an email of 255', { email: `${'a'.repeat(243)}@example.com` }, false],
  ['a password of 11', { password: 'a'.repeat(11) }, false],
  ['a password of 12', { password: 'a'.repeat(12) }, true],
  ['a password of 128 emojis', { password: '🙂'.repeat(128) }, true],
  ['a password of 129', { password: 'a'.repeat(129) }, false],
])('FR-01 the registration checks %s', (_what, change, isAccepted) => {
  expect(registrationSchema.safeParse({ ...registration, ...change }).success).toBe(isAccepted);
});

test.each([
  ['the longest password that can be registered', '🙂'.repeat(128), true],
  ['a password of 512', 'a'.repeat(512), true],
  ['a password of 513', 'a'.repeat(513), false],
])('FR-02 the sign in checks %s', (_what, password, isAccepted) => {
  expect(signInSchema.safeParse({ ...credentials, password }).success).toBe(isAccepted);
});
