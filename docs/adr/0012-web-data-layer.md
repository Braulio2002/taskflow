# ADR 0012: En la web, los datos del servidor son de TanStack Query y la sesión tiene su propio lugar

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

En una web, casi todo lo que parece estado es una copia de algo que está en el servidor. Guardarlo a mano obliga a resolver en cada pantalla cuándo pedirlo, cuándo repetir y cuándo está viejo. La sesión es distinta: de ella depende qué páginas se pueden abrir, y cambia para todas las pestañas a la vez.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Un almacén global (Redux o Zustand) para todo | Un solo lugar | Se vuelve a escribir la caché, los reintentos y la espera |
| Los *loaders* de React Router para los datos | Piden antes de pintar la página | No comparten una respuesta entre pantallas ni la vuelven a pedir solos |
| **TanStack Query para los datos y un almacén pequeño para la sesión** | Cada cosa con la herramienta de su tamaño | Dos piezas que coordinar cuando cambia la persona |

## Decisión

- **Un solo cliente HTTP**, en `web/src/shared/services/http-client.ts`. Espera 10 segundos, valida cada respuesta con su esquema y falla siempre con el mismo tipo de error. Ninguna pantalla llama a `fetch`: lo impide el linter.
- **TanStack Query** guarda lo que viene del servidor. Repite una vez, y solo si fue la red o un error del servidor.
- **Ningún cambio se muestra antes de tiempo.** Las fechas, el promedio y las cifras los decide la API: la pantalla dice «Guardando» y cambia una sola vez, con lo que quedó guardado.
- **La sesión** vive en `web/src/features/accounts/store/session.store.ts`, con su token solo en memoria. Si vence a mitad de uso, todas las peticiones esperan una sola renovación y se repiten una vez. Solo un `401` al renovar la da por terminada: quedarse sin internet no cierra la sesión.
- **Las páginas privadas se protegen antes de mostrarse**, en el router. Quien autoriza cada operación es la API; esto solo decide qué pantalla mostrar.
- **Cada persona tiene su propia caché.** Al cambiar, también desde otra pestaña, se empieza con una vacía, y lo que la API conteste tarde a la anterior queda donde nadie lo ve. En `localStorage` queda solo su identificador, o que su sesión venció, para avisar a las demás pestañas; ningún token.

## Consecuencias

- Lo que una persona vio no aparece en la sesión de otra.
- El linter y `web/.dependency-cruiser.cjs` cuidan los límites: una funcionalidad no entra en otra, y lo compartido no conoce a ninguna.
- La web pesa 143 kB comprimidos al abrir el ingreso, 145 al abrir las tareas y 137 al abrir el reporte, contra un límite de 150 (NFR-05). Para lograrlo se usa la versión reducida de Zod, y el formulario de una tarea, que tiene dos campos, no carga la librería de formularios del ingreso: con ella se pasaría del límite.

**Evidencia:** `web/src/app/tests/session.test.tsx`, `web/src/features/accounts/tests/session.store.test.ts`, `web/src/features/accounts/tests/private-api.test.ts` y `web/.size-limit.json`.
