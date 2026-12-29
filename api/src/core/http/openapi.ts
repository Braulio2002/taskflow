import type { FastifyDynamicSwaggerOptions } from '@fastify/swagger';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';

type TransformObject = NonNullable<FastifyDynamicSwaggerOptions['transformObject']>;

/** Cómo se identifica una persona en las rutas que lo piden. Cada una lo nombra en su `security`. */
const securitySchemes = { accessToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } as const;

/** La librería describe cada esquema dos veces, como entrada y como salida. En el contrato quedan solo los que se usan. */
const describeUsedSchemas: TransformObject = (document) => {
  const described = jsonSchemaTransformObject(document);
  const schemas = 'components' in described ? (described.components.schemas ?? {}) : {};
  const text = JSON.stringify(described);
  const used = Object.entries(schemas).filter(([name]) => text.includes(`"#/components/schemas/${name}"`));
  return { ...described, components: { securitySchemes, schemas: Object.fromEntries(used) } };
};

/** El contrato se genera con los mismos esquemas que validan cada petición, así que no puede decir otra cosa. */
export const openapiOptions: FastifyDynamicSwaggerOptions = {
  openapi: {
    openapi: '3.1.0',
    info: { title: 'TaskFlow API', version: '1.0.0', description: 'Cuentas, sesiones, tareas y reportes.' },
    servers: [{ url: '/', description: 'La misma dirección de la web' }],
    components: { securitySchemes },
  },
  transform: jsonSchemaTransform,
  transformObject: describeUsedSchemas,
};
