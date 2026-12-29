# ADR 0002: Cola entre servicios, con el evento guardado junto al cambio

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

La API avisa al worker cada vez que cambia algo que el reporte usa: una tarea se crea, se borra, cambia de estado o de título (BR-06). Si el aviso se pierde, el reporte sale mal y nadie se entera.

Guardar en la base y publicar en la cola son dos pasos. Un corte entre los dos deja un cambio sin aviso, o un aviso de algo que nunca se guardó.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| La API llama al worker por HTTP | Lo más directo | Si el worker cae, la API espera o pierde el aviso |
| Publicar en la cola después de guardar | Poco código | Un corte entre los dos pasos pierde el evento |
| Leer el registro interno de PostgreSQL (CDC) | No toca el código | Otra herramienta que operar, demasiado para este tamaño |
| **Guardar el evento en la misma transacción y publicarlo después** | Todo cambio que el reporte usa tiene su evento, y ningún evento habla de algo que no se guardó | Una tabla más y un publicador que la vacía. Un evento puede llegar dos veces |

## Decisión

El patrón *transactional outbox*. La tarea y su evento se guardan juntos en `outbox_events`, y un publicador que corre dentro de la API los envía a RabbitMQ.

- **Publica una sola copia de la API**, la que tiene un `pg_try_advisory_lock` de sesión. Si su conexión cae, otra toma el relevo. Si la red la corta sin avisar, PostgreSQL lo nota en un minuto (`tcp_keepalives` en `roles.sql`).
- **De uno en uno y con confirmación.** Un evento se marca como enviado solo con un `ack` sin un `basic.return` antes. RabbitMQ también confirma lo que no llegó a ninguna cola, así que mirar solo el `ack` no alcanza: se publica con `mandatory`, porque sin esa opción no avisa. Un `nack` significa que no aceptó el mensaje, casi siempre porque la cola está llena y a veces por un error interno. En los dos casos el evento se queda y se reintenta.
- **Si ninguna cola recibe un evento**, espera solo su dueña. Se reintenta cada 5 segundos y los demás siguen saliendo. Queda registrado como error, porque significa que falta una conexión entre el intercambio y la cola.
- **Ante cualquier otro fallo** se cierra la conexión, se suelta el turno y se vuelve a empezar. La espera entre intentos crece hasta un máximo de 5 segundos, y cada confirmación tiene 5 segundos para llegar.

RabbitMQ y no Kafka: hace falta un límite de intentos por mensaje, una cola para apartar los que fallan y un rechazo cuando no hay lugar. RabbitMQ trae las tres cosas y es menos que operar; el historial que se puede releer, lo fuerte de Kafka, aquí no se usa. El orden lo da un solo consumidor activo ([ADR 0004](0004-single-active-consumer.md)). RabbitMQ y no una tabla que el worker consulte: el worker no entra en la base de la API.

## Consecuencias

- Con la cola caída o llena se sigue trabajando. Los eventos esperan en PostgreSQL y salen después.
- La garantía es esta: todo cambio que el reporte usa, ya confirmado en PostgreSQL, tiene su evento, y ese evento se publica al menos una vez mientras la base se conserve. Si se pierde después, por ejemplo al borrar el volumen de la cola, el hueco en la numeración lo delata ([ADR 0003](0003-numbered-task-copy.md)).
- El contenido del evento se borra al confirmarse, porque lleva títulos.
- Publicar de uno en uno tiene un techo. No se agrega paralelismo sin medir, porque el worker también procesa de uno en uno ([ADR 0004](0004-single-active-consumer.md)).
- Dos datos dicen dónde está el problema. Si la cola crece o está en su tope, falta worker. Si crece el outbox con la cola casi vacía, falla RabbitMQ o el publicador.

**Evidencia:** `api/src/core/tests/outbox.integration.test.ts`, con PostgreSQL y RabbitMQ reales: el orden y la forma de cada evento, la cola caída y su regreso, un evento que nadie recibe, el relevo entre dos copias de la API y el apagado a mitad de un envío. `rabbitmq-publisher.integration.test.ts` prueba lo que RabbitMQ devuelve, rechaza o deja sin contestar. Pendiente, en la fase 4: la caída de 60 segundos con el sistema completo (NFR-04) y el techo.
