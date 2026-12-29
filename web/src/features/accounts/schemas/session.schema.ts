import * as z from 'zod/mini';

const filledText = z.string().check(z.minLength(1));

export const sessionSchema = z.object({
  user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }),
  accessToken: filledText,
});

/** Quién ingresó, y con qué se piden sus datos mientras dure la sesión. */
export type OpenSession = z.infer<typeof sessionSchema>;
