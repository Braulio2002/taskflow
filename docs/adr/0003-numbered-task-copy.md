# ADR 0003: El worker mantiene su copia, con los cambios numerados

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El worker necesita todas las tareas de una persona para calcular. Los eventos pueden llegar repetidos y, si se borra un volumen o se restaura un respaldo, también pueden faltar. Un reporte incompleto que parece correcto es el peor resultado posible.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Leer la base de la API | Siempre al día | Une los esquemas de los dos servicios |
| Preguntar a la API en cada reporte | Sin copia | Le carga justo el trabajo que se quería sacar de ahí |
| Mandar todas las tareas dentro del pedido | Sin estado en el worker | Mensajes sin límite de tamaño |
| Copia y tabla de mensajes ya vistos | Reconoce repetidos | No reconoce los que faltan |
| **Copia y un número por cambio de cada persona** | Con un solo número reconoce repetidos y faltantes | Los cambios de una misma persona se guardan de uno en uno |

El número no sale de un `SEQUENCE` de PostgreSQL: `nextval` no se deshace con un `ROLLBACK`, y cada hueco sería una falsa alarma.

## Decisión

### Cómo se guarda un cambio

Todo ocurre en una transacción, siempre en este orden:

1. Bloquear la fila de la persona sin sumar: `SELECT … FOR NO KEY UPDATE`.
2. Leer la tarea, o la clave de idempotencia, ya con el bloqueo.
3. Si el cambio no tiene efecto, responder y terminar. No se gasta un número.
4. Si solo cambia la descripción, guardar la tarea y subir su versión, sin número ni evento: el worker no la usa (BR-06).
5. En los demás casos, sumar 1 a `users.last_sequence`, guardar el cambio y guardar su evento.

Dos pestañas no pueden cruzarse, porque la segunda espera en el paso 1 y lee lo que dejó la primera. `UNIQUE (user_id, sequence)` impide repetir un número. Que no falte ninguno lo da la transacción: sumar y guardar el evento son un solo método.

### Cómo lo aplica el worker

| Llega el número | Qué hace |
|---|---|
| El siguiente | Lo aplica |
| Uno menor o igual al último | Lo ignora: es un repetido |
| Uno menor, que es un pedido de reporte, con la copia incompleta | Lo atiende: RabbitMQ lo rechazó y lo adelantaron los que salieron después ([ADR 0002](0002-queue-with-transactional-outbox.md)). Si ya se había contestado, la API reconoce el aviso repetido |
| Uno mayor | Hay un hueco: marca la copia como incompleta y sigue |

Un tipo de evento que el worker no conoce cuenta como un hueco. Si se borra la cuenta, se borran sus tareas y queda solo la fila de la persona, con su identificador y su último número: sin ese número, un evento repetido volvería a crear sus datos.

Con la copia incompleta no se calcula. Al llegar un pedido de reporte, el worker pide una copia completa y la API la envía en lotes de 500 tareas, leídos en una sola transacción y con números consecutivos. Siempre va al menos un lote, aunque la persona no tenga tareas.

El primer lote vacía la copia y anota su número en `owners.snapshot_first_sequence`. Cualquier hueco borra esa anotación. El último lote, el `n` de `n`, da la copia por completa solo si su número es el anotado más `n - 1`. Así, si se pierde un lote, la copia nunca se da por buena.

### Cómo reconoce la API un aviso repetido

De vuelta no hay numeración. Cada aviso del worker lleva el número del pedido que lo originó, y la fila del reporte dice en qué paso va. Un número menor al del reporte es un repetido y se ignora.

## Consecuencias

- Si falta un número, el reporte no se genera hasta corregir la copia. Si vuelve a faltar, falla con `COPY_INCOMPLETE`.
- El pedido de reporte lleva su número, así que incluye todo lo guardado antes de pedirlo.
- Las escrituras de una misma persona no van en paralelo. Con una persona usando dos pestañas no se nota.
- La copia va un poco detrás de la API, normalmente menos de un segundo. La pantalla dice cuántas tareas cambiaron después (FR-16).
- Al restaurar un respaldo, el contador pasa a la hora actual en milisegundos. Así queda por encima de lo que el worker ya vio, aunque se restaure dos veces el mismo archivo.
- Pedir la copia por HTTP sería más corto. Se descartó porque haría falta otra autenticación entre servicios, el worker dependería de que la API responda y habría que decidir en qué punto de la serie encaja lo recibido.

**Evidencia:** `worker/tests/unit/test_apply_event.py` inventa historias de cambios, las repite y les quita eventos: la copia siempre termina igual, o marcada como incompleta. `worker/tests/integration/test_failures.py` corta la base y la cola en medio del trabajo, y la copia queda como si no hubiera habido cortes. `tests/infrastructure/restart.sh` apaga RabbitMQ y el worker, y al volver compara la copia con las tareas de la API. `api/src/features/tasks/tests/tasks.integration.test.ts` comprueba que la numeración no tiene huecos aunque lleguen peticiones a la vez. `tests/infrastructure/reports.sh` le quita un cambio a la copia y comprueba que se repara antes de calcular. `tests/infrastructure/outages.sh` borra el volumen de RabbitMQ con cambios sin entregar, y el siguiente reporte pide la copia completa y sale bien. `tests/infrastructure/backup.sh` restaura un respaldo y comprueba el contador.
