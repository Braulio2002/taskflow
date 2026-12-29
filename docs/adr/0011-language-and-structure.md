# ADR 0011: Código en inglés, comentarios en español y una carpeta por servicio

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El producto es para personas que hablan español. El código usa lenguajes, librerías y herramientas en inglés. Mezclar los dos idiomas en un archivo (`crearTask`) obliga a recordar cuál tocaba en cada caso.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Todo en español | Una sola lengua para el equipo | Choca con las librerías y termina mezclado |
| El negocio en español y lo técnico en inglés | Las reglas se leen como las dice el negocio | Dos idiomas en cada línea |
| Todo en inglés, también los comentarios | Un solo idioma en cada archivo | El porqué de cada decisión queda en un idioma que no es el del equipo |
| **El código en inglés; los comentarios y lo que lee una persona, en español** | El código encaja con las librerías y las explicaciones se leen sin traducir | Hace falta un glosario para unir la pantalla con el código |

## Decisión

Va en inglés todo lo que ejecuta una máquina, incluidos los nombres de archivos y carpetas, los registros y los commits. Van en español los comentarios, los textos de la web, el CSV y la documentación. La API envía códigos y la web los traduce.

Cada servicio tiene su carpeta y sus dependencias. No comparten código, solo los contratos de `contracts/`.

## Consecuencias

- El [glosario](../glossary.md) es parte del código: un término nuevo entra ahí en el mismo cambio.
- Agregar otro idioma a la web no toca la API.
- Un cambio que afecta a dos servicios se nota, porque pasa por `contracts/`.

**Evidencia:** [`CONTRIBUTING.md`](../../CONTRIBUTING.md) y las reglas de nombres de `api/eslint.config.js` y `web/eslint.config.js`. Pendiente: las del worker.
