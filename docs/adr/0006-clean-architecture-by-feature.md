# ADR 0006: Clean Architecture por funcionalidad en la API

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

La API tiene reglas que importan: cuándo una sesión se renueva, cuántos intentos se permiten, qué paso puede dar una tarea. Si esas reglas viven dentro de una ruta o de una consulta, probarlas exige levantar un servidor y una base, y cambiar de librería obliga a tocarlas.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Rutas que consultan la base | Lo más corto para un CRUD | Las reglas quedan repartidas y solo se prueban con todo levantado |
| Capas para toda la API: `controllers/`, `services/`, `repositories/` | Conocida por todos | Un cambio en las cuentas toca cuatro carpetas mezcladas con las tareas |
| **Una carpeta por funcionalidad, y capas adentro** | Todo lo de las cuentas está junto, y las reglas se prueban solas | Más archivos que un CRUD directo |

## Decisión

Cada funcionalidad vive en `api/src/features/<feature>/` con cuatro capas. Las dependencias van hacia adentro: `presentation` e `infrastructure` conocen `application`, no se conocen entre sí, y `application` conoce `domain`.

- **`domain`** son funciones y tipos puros. No importan ninguna librería, no leen el reloj y no crean identificadores.
- **`application`** tiene un archivo por caso de uso y declara lo que necesita como interfaces, en `<feature>.ports.ts`.
- **`<feature>.feature.ts`** es el único archivo de la funcionalidad que conoce todas sus capas, y ahí se conectan.

`api/.dependency-cruiser.cjs` lo comprueba en cada cambio: un import en la dirección equivocada detiene el CI.

El worker lleva las mismas capas, pero sin carpeta de funcionalidades, porque tiene una sola. La web no las lleva: se ordena por funcionalidad y toma de aquí solo la regla de dependencias ([ADR 0012](0012-web-data-layer.md)).

## Consecuencias

- Las pruebas unitarias de las reglas corren sin red ni base. Las de integración usan un PostgreSQL real, porque los bloqueos y los permisos no se pueden imitar.
- Cambiar Kysely o Fastify toca una capa y no las reglas.
- Una pantalla simple pasa por más archivos. Se acepta porque las tareas y los reportes repiten la misma forma.

**Evidencia:** `api/.dependency-cruiser.cjs` y las pruebas de `api/src/features/*/tests`.
