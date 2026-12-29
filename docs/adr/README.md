# Decisiones de arquitectura

Cada archivo explica una decisión: qué problema había, qué opciones se miraron y qué se pierde con la elegida. Una decisión que cambia no se borra: se marca como reemplazada y se enlaza la nueva.

| ADR | Decisión |
|---|---|
| [0001](0001-separate-report-service.md) | El reporte lo hace otro servicio |
| [0002](0002-queue-with-transactional-outbox.md) | Cola entre servicios, con el evento guardado junto al cambio |
| [0003](0003-numbered-task-copy.md) | El worker mantiene su copia, con los cambios numerados |
| [0004](0004-single-active-consumer.md) | Un consumidor activo en la cola de eventos |
| [0009](0009-secrets-on-first-start.md) | Claves generadas en el primer arranque |
| [0011](0011-language-and-structure.md) | Código en inglés, comentarios en español y una carpeta por servicio |

Los números que faltan (0005 a 0008 y 0010) están reservados para decisiones que se escriben con su fase. Las fases están en el [README](../../README.md#en-qué-va).
