# Decisiones de arquitectura

Cada archivo explica una decisión: qué problema había, qué opciones se miraron y qué se pierde con la elegida. Una decisión que cambia no se borra: se marca como reemplazada y se enlaza la nueva.

| ADR | Decisión |
|---|---|
| [0001](0001-separate-report-service.md) | El reporte lo hace otro servicio |
| [0002](0002-queue-with-transactional-outbox.md) | Cola entre servicios, con el evento guardado junto al cambio |
| [0003](0003-numbered-task-copy.md) | El worker mantiene su copia, con los cambios numerados |
| [0004](0004-single-active-consumer.md) | Un consumidor activo en la cola de eventos |
| [0005](0005-report-files-in-a-store.md) | El archivo del reporte va a un almacén, y por la cola viaja su identificador |
| [0006](0006-clean-architecture-by-feature.md) | Clean Architecture por funcionalidad en la API |
| [0007](0007-fastify-without-a-container.md) | Fastify, con las piezas conectadas a mano |
| [0008](0008-short-token-and-refresh-cookie.md) | Token de 15 minutos y renovación en una cookie que los scripts no leen |
| [0009](0009-secrets-on-first-start.md) | Claves generadas en el primer arranque |
| [0010](0010-typescript-6.md) | TypeScript 6.0 y no 7 |
| [0011](0011-language-and-structure.md) | Código en inglés, comentarios en español y una carpeta por servicio |
| [0012](0012-web-data-layer.md) | En la web, los datos del servidor son de TanStack Query y la sesión tiene su propio lugar |
| [0013](0013-linux-server.md) | Un servidor Linux que se prepara con un script y respalda cifrado |
| [0014](0014-aws.md) | Diseño en AWS, validado y sin aplicar |
