# ADR 0004: Un consumidor activo en la cola de eventos

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

Los cambios de una persona deben aplicarse en orden. Con dos workers leyendo la misma cola, el cambio 8 puede terminar antes que el 7.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Varios consumidores a la vez | Más velocidad | Pierde el orden y obliga a pedir copias completas a cada rato |
| Una cola por grupo de personas | Orden y velocidad | Más colas y más reglas, sin una carga que lo pida |
| **Un consumidor activo y otros de relevo** | Orden simple. Si cae uno, RabbitMQ activa al siguiente | La velocidad tiene un techo |

## Decisión

`x-single-active-consumer` en `worker.events`, y hasta 20 mensajes en la mano que se atienden en orden. La cola de resultados no lo lleva: puede haber dos avisos de un mismo reporte, pero cada uno trae el número de su pedido y la API ignora el atrasado ([ADR 0003](0003-numbered-task-copy.md)).

**El consumidor activo da el orden; la base da la seguridad.** RabbitMQ decide a quién entrega, pero no detiene a un worker que quedó congelado. Por eso cada transacción bloquea la fila de la persona y vuelve a mirar el número antes de escribir. Si despierta el worker anterior, encuentra el número ya aplicado y no hace nada. Si estaba escribiendo un reporte, descubre que perdió el bloqueo y borra los archivos que acaba de dejar.

### Por qué varios mensajes en la mano

Guardar un cambio y contestar su mensaje son dos esperas al disco. De uno en uno, el disco pone el techo. Con varios en la mano, los cambios de tareas seguidos se guardan juntos, en una sola transacción, y se contestan después: 20 mensajes comparten las dos esperas.

- **Nada se contesta antes de estar guardado.** Si el grupo falla, no se guardó ninguno, y se atienden de uno en uno. Así se sabe cuál falló y solo ese gasta un intento.
- **Los pedidos de reporte, las copias completas y las cuentas eliminadas van solos.** Escriben archivos o contestan a la API, y eso no se deshace con la transacción.
- **Son 20 y no más** porque, si el worker muere de golpe, todos los que tenía en la mano gastan un intento.

### Qué pasa cuando algo falla

| Fallo | Qué hace el worker | ¿Gasta un intento? |
|---|---|---|
| No responde algo que hace falta: PostgreSQL, la confirmación de una respuesta o, al borrar una cuenta, la carpeta de reportes | Conserva los mensajes y su turno, y reintenta desde el mismo evento. Si pasan 10 minutos sin avanzar, deja de recibir (`basic.cancel`), devuelve los mensajes con `basic.nack` y se vuelve a conectar cuando la base responde | No |
| El worker muere o pierde la conexión con mensajes en la mano | Nada: RabbitMQ los devuelve solo, en el mismo orden | Sí, todos los que tenía. Al tercero van a la cola de muertos, y el hueco se corrige con la copia completa |
| El mensaje no se puede procesar | Espera un momento y lo devuelve con `basic.reject`. Detrás devuelve los que le siguen, con `basic.nack`, para que lleguen otra vez en orden | Sí, solo ese. Al tercero va a la cola de muertos. Si pasa mientras el worker se apaga, no contesta ninguno y gastan un intento todos los que tenía |
| El mensaje está mal formado | Va directo a la cola de muertos | No aplica |

La diferencia entre `nack` y `reject` existe desde RabbitMQ 4.3. Antes, los dos gastaban intentos y una caída larga de la base mandaba mensajes sanos a la cola de muertos. Por eso la versión de la imagen está fijada.

El worker no devuelve los mensajes enseguida para no perder el orden. En cuanto deja de recibir, RabbitMQ activa al otro worker y le entrega los eventos siguientes antes de recuperar estos, y la copia queda con un hueco. Por lo mismo, al apagarse termina todo lo que tiene en la mano antes de soltar el turno. El límite de 10 minutos existe porque RabbitMQ le quita el mensaje a quien no contesta en 30, y eso sí gasta un intento.

Al devolverlos también importa el orden de los pasos. Sin dejar de recibir primero, RabbitMQ los entrega otra vez por el mismo canal, y cerrar ese canal con ellos en la mano gasta un intento. Lo encontró una prueba con la base caída.

La API recibe las respuestas del worker con las mismas reglas, salvo la espera: devuelve el mensaje enseguida, porque en esa cola el orden no importa.

Volver a conectarse tampoco cuenta como estar bien: la base puede contestar una consulta de prueba y fallar con cada mensaje, por ejemplo con el disco lleno. La espera entre intentos crece hasta que un mensaje se atiende.

No se usa la espera entre reintentos de RabbitMQ (`delayed-retry`): dejaría pasar el mensaje siguiente y crearía un hueco.

## Consecuencias

- Agregar workers da respaldo, no velocidad.
- Si solo el worker activo pierde su base, el relevo tarda hasta 10 minutos, tenga o no un mensaje en la mano: uno podría venir en camino, y al soltar el turno el siguiente se le adelantaría. Mientras espera, su contenedor aparece como no saludable. En ese relevo todavía puede quedar un hueco, que se corrige con la copia completa.
- Apagar el worker mientras espera a la base gasta un intento de cada mensaje que tiene en la mano. Con la base caída no pasa de uno: al arrancar otra vez no toma mensajes hasta que contesta. Si contesta pero no deja guardar, por ejemplo con el disco lleno, apagarlo tres veces sí manda esos mensajes a la cola de muertos, y el hueco se corrige con la copia completa.
- Mientras devuelve un mensaje que falló puede llegar uno nuevo y adelantarse a los que estaban en la mano. Es una ventana de milisegundos y también deja un hueco que se corrige solo.
- El techo es lo que procesa un worker: 37 eventos por segundo y, con seis personas pidiendo reportes sin pausa, 1.6 reportes por segundo, en el equipo de las mediciones y con un disco mecánico. El límite de 30 reportes por hora deja a 50 personas pedir 0.42 por segundo, la cuarta parte de ese techo. Si algún día queda corto, el paso siguiente es repartir a las personas en varias colas, y eso no cambia los eventos ni el cálculo.
- Una sola cola significa que un mensaje que se reintenta hace esperar a todos. Por eso son tres intentos y cada consulta del worker tiene 5 segundos. También esperan todos si la carpeta falla al borrar una cuenta: seguir de largo dejaría archivos de alguien que ya no existe.
- La copia completa corrige cualquier hueco menos uno. Si el aviso de una cuenta eliminada termina en la cola de muertos, de esa persona ya no llega nada más, y hay que reenviarlo a mano.
- Las colas son `quorum` aunque hay un solo nodo, así que aquí no replican. Se usan por el límite de intentos y por el envío seguro a la cola de muertos, y la misma definición sirve con tres nodos.
- Los límites van en políticas y no como argumentos de la cola. Los argumentos no se pueden cambiar después, y una política sí.

**Evidencia:** `tests/infrastructure/rabbitmq.sh` comprueba el consumidor activo único y los límites de las cuatro colas. `worker/tests/integration/test_handover.py` prueba el relevo entre dos workers cuando uno se apaga, y que uno sin base por un momento conserva su turno. `worker/tests/integration/test_image.py` mata al worker con `SIGKILL`. `worker/tests/integration/test_failures.py`, `worker/tests/integration/test_events.py` y `api/src/core/tests/rabbitmq-consumer.integration.test.ts` comprueban la tabla de fallos. `worker/tests/unit/test_message_groups.py` comprueba los grupos: una sola transacción, un cambio que falla en el medio, un pedido de reporte entre cambios y el apagado. `tests/load/run.sh` mide el techo y el tiempo de un reporte (NFR-03).
