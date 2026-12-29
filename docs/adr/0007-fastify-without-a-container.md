# ADR 0007: Fastify, con las piezas conectadas a mano

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

Hace falta un servidor HTTP que valide lo que entra, publique su contrato OpenAPI y permita entregarle a cada caso de uso lo que necesita.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Express | El más conocido | La validación, el contrato y el manejo de errores se arman aparte |
| NestJS | Trae estructura e inyección de dependencias | La conexión ocurre en decoradores: para saber quién recibe qué hay que conocer el framework, y sus decoradores entran en los casos de uso |
| **Fastify, conectando las piezas en un archivo** | Valida y documenta con el mismo esquema. La conexión se lee como código común | Si el sistema creciera a decenas de funcionalidades, ese archivo se haría largo |

## Decisión

Fastify con esquemas de Zod. El mismo esquema valida la petición, da el tipo a TypeScript y genera `contracts/openapi.json`. Una prueba falla si el archivo publicado no es el de las rutas.

Las dependencias se entregan por el constructor, y cada funcionalidad las conecta en su `*.feature.ts`. `api/src/app.ts` arma la aplicación sin abrir un puerto, así que las pruebas usan la misma que producción.

## Consecuencias

- No hay contenedor que aprender ni errores de conexión al arrancar: los detecta el compilador.
- Todos los errores salen por un solo traductor, con el formato de RFC 9457 y un código estable. Nginx responde los suyos con ese mismo formato.
- Con más de unas diez funcionalidades convendría revisar esta decisión.

**Evidencia:** `api/tests/contract.test.ts` y `api/src/core/tests/http-server.test.ts`.
