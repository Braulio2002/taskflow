# ADR 0010: TypeScript 6.0 y no 7

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 31/03/2027

## Contexto

TypeScript 7 es la versión actual y compila más rápido. Pero parte del control de calidad depende del linter con información de tipos, que detecta promesas sin esperar o condiciones que nunca cambian. Esa herramienta, `typescript-eslint`, admite hoy hasta la 6.0: su última versión, la 8.79, pide `typescript <6.1.0`.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| TypeScript 7 sin esas reglas | La versión actual | Se pierde el control que más errores reales encuentra |
| Las dos versiones: la 7 compila y la 6 alimenta al linter | Se conserva todo | Dos compiladores que podrían no estar de acuerdo |
| **TypeScript 6.0 en todo** | Un solo compilador y todas las reglas | Compila más lento |

## Decisión

TypeScript 6.0.3 en la API y en la web, con `typescript-eslint` en su nivel más estricto. En un proyecto de este tamaño, revisar los tipos toma segundos.

## Consecuencias

- Se pasa a la 7 cuando `typescript-eslint` la admita. La fecha de revisión es para volver a mirarlo.
- Dependabot propone las versiones mayores por separado, así que ese cambio no llega escondido entre otros.

**Evidencia:** `peerDependencies` de `typescript-eslint` 8.79.0, consultado el 29/12/2026.
