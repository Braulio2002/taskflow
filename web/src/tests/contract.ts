import { z } from 'zod';
import openapi from '../../../contracts/openapi.json' with { type: 'json' };

/** OpenAPI guarda los esquemas en un lugar y Zod busca las referencias en otro: `$defs`. */
const $defs = z
  .record(z.string(), z.record(z.string(), z.json()))
  .parse(JSON.parse(JSON.stringify(openapi.components.schemas).replaceAll('#/components/schemas/', '#/$defs/')));

/** Un esquema del contrato, para comprobar lo que la web envía y lo que las pruebas responden por la API. */
export function schemaOf(name: string) {
  const schema = $defs[name];
  if (schema === undefined) throw new Error(`The contract has no ${name}`);
  return z.fromJSONSchema({ ...schema, $defs });
}
