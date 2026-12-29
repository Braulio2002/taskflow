/** Lo que devuelve quien convierte un texto en un valor del dominio: el valor, o el código de lo que está mal. */
export type Parsed<Value, Code extends string> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly code: Code };
