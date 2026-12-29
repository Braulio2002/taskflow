import { z } from 'zod';
import type { Parsed } from '../../shared/domain/parsed.ts';

/**
 * Un campo de texto que valida el dominio. La regla vive en un solo lugar y de aquí en adelante el valor ya tiene su
 * tipo. `documentation` solo describe el campo en el contrato.
 */
export function parsedText<Value, Code extends string>(
  parse: (text: string) => Parsed<Value, Code>,
  documentation: { description: string; minLength?: number; maxLength: number; example?: string },
) {
  return z
    .string()
    .meta(documentation)
    .transform((text, context) => {
      const parsed = parse(text);
      if (parsed.ok) return parsed.value;
      context.issues.push({ code: 'custom', message: parsed.code, input: text });
      return z.NEVER;
    });
}
