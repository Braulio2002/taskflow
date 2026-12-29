# ADR 0001: El reporte lo hace otro servicio

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El reto pide un servicio que genere el reporte. Aun así hace falta una razón propia, porque el promedio que muestra la pantalla sale de una consulta de milisegundos.

Lo que pesa: que las tareas sigan funcionando aunque el reporte falle, y que cada parte se pueda cambiar y desplegar a su ritmo.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| La API genera el archivo | Un servicio menos y una sola base. El rendimiento no lo impide: 10 000 filas son pocas para un solo proceso | Un fallo o un consumo de memoria del reporte afecta a las tareas |
| Un proceso aparte que lee la base de la API | Simple de escribir | Cada cambio de tablas rompe a los dos |
| **Un servicio aparte, con sus datos** | Si falla o se despliega, las tareas siguen | Más piezas que operar, y los datos llegan con un pequeño retraso |

## Decisión

Un worker en Python con su propia base. El promedio de la pantalla es un dato vivo que calcula la API. El reporte es una foto fija: un archivo con todas las tareas, de un momento exacto.

## Consecuencias

- Si el worker está apagado, solo deja de haber reportes nuevos.
- En local las dos bases comparten un servidor PostgreSQL para no gastar memoria, así que ese servidor es un punto único de fallo. Están separadas por usuario y por base, y ningún servicio conoce la del otro.
- Dos lugares calculan el promedio. Para que nunca den cifras distintas, los dos pasan los mismos casos de `contracts/`.
- Para un equipo pequeño y este tamaño, un solo programa bien dividido bastaría. La separación se paga porque el reto la pide y porque el reporte tiene otro ritmo de trabajo.

**Evidencia:** `tests/infrastructure/restart.sh` apaga el worker, y mientras tanto se siguen creando tareas. `api/src/features/reports/tests/reports.integration.test.ts` comprueba que un reporte que nadie contesta falla a los 30 segundos; `request-report.use-case.test.ts`, en la misma carpeta, que entonces se puede pedir otro (FR-15), y `web/e2e/reports.spec.ts` lo recorre en la pantalla. La API y el worker pasan los mismos casos de `contracts/rules/average-resolution.json`.
