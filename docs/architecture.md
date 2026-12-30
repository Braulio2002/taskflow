# Arquitectura

Qué piezas tiene TaskFlow, cómo se hablan y dónde está cada idea en el código. El porqué de cada decisión, con lo que se descartó, está en los [ADR](adr/README.md).

## El sistema y quién lo usa

```mermaid
flowchart LR
  person([Persona]) -->|lleva sus tareas y baja su reporte| taskflow[TaskFlow]
  operator([Quien opera]) -->|respaldos, mensajes muertos, cuentas por borrar| taskflow
```

No usa ningún servicio externo: ni correo, ni inicio de sesión de terceros, ni analítica. La letra y los íconos salen de la propia web.

## Los contenedores

```mermaid
flowchart LR
  browser([Navegador]) -->|HTTP, puerto 8080| web

  subgraph app[Red app]
    web[web<br/>Nginx: entrega la web<br/>y pasa /api/]
    api[api<br/>Node y Fastify]
    web -->|/api/| api
  end

  subgraph data[Red data, sin salida a internet]
    apidb[(PostgreSQL<br/>base taskflow_api)]
    queue{{RabbitMQ}}
    worker[worker<br/>Python]
    workerdb[(PostgreSQL<br/>base taskflow_worker)]
  end

  files[/Volumen de reportes/]

  api -->|la tarea y su evento,<br/>en una transacción| apidb
  api -->|eventos| queue
  queue -->|eventos, en orden| worker
  worker -->|respuestas| queue
  queue -->|respuestas| api
  worker -->|copia de las tareas| workerdb
  worker -->|escribe CSV y JSON| files
  files -->|solo lee| api
```

| Contenedor | Qué hace | Qué puede tocar |
|---|---|---|
| `web` | Única puerta de entrada. Entrega la web y pasa a la API lo que llega a `/api/` | La API. No ve la base ni la cola |
| `api` | Cuentas, sesiones, tareas y pedidos de reporte | Su base, publicar eventos, leer respuestas y leer archivos de reportes |
| `worker` | Mantiene una copia de las tareas y arma los reportes | Su base, leer eventos, publicar respuestas y escribir archivos |
| `postgres` | Un servidor con dos bases. Cada servicio tiene su usuario y no puede entrar a la del otro | |
| `rabbitmq` | Dos colas de trabajo y dos para los mensajes que nadie pudo procesar | |

La API y el worker nunca se llaman entre sí. Todo pasa por la cola, así que ninguno depende de que el otro esté en marcha ([ADR 0002](adr/0002-queue-with-transactional-outbox.md)). También hay tareas puntuales, que corren y terminan: `secrets` crea las claves en el primer arranque y `migrations` prepara las tablas.

## Cómo viaja un reporte

```mermaid
sequenceDiagram
  actor P as Persona
  participant A as API
  participant D as Base de la API
  participant Q as RabbitMQ
  participant W as Worker
  P->>A: Completa una tarea
  A->>D: Guarda la tarea y el evento 24, juntos
  A-->>P: 200
  A->>Q: task.status-changed (24)
  Q->>W: 24
  W->>W: Actualiza su copia
  P->>A: Pide un reporte
  A->>D: Guarda el pedido y el evento 25, juntos
  A-->>P: 202 y la dirección del reporte
  A->>Q: report.requested (25)
  Q->>W: 25
  W->>W: Calcula con su copia y escribe CSV y JSON
  W->>Q: report.generated
  Q->>A: report.generated
  A->>D: Guarda las cifras
  loop cada segundo
    P->>A: ¿Ya está?
  end
  A-->>P: Listo, con sus cifras
```

El número de cada evento es lo que sostiene todo lo demás ([ADR 0003](adr/0003-numbered-task-copy.md)):

- **Al guardar**, cada cambio suma 1 al contador de la persona, con su fila bloqueada. Dos pestañas no se cruzan.
- **Al publicar**, una sola copia de la API envía los eventos en orden, en tandas de hasta 100, y marca cada uno cuando RabbitMQ lo confirma.
- **Al recibir**, un solo worker los aplica en orden, y guarda juntos los cambios seguidos. Si uno llega repetido, lo ignora. Si falta uno, lo sabe.
- **Si falta uno**, el siguiente reporte pide a la API una copia completa antes de calcular. Un reporte nunca sale incompleto en silencio.

## Los datos

La base de la API es la que manda. La del worker es una copia que se puede reconstruir.

```mermaid
erDiagram
  users ||--o{ sessions : abre
  sessions ||--o{ refresh_tokens : renueva
  users ||--o{ tasks : tiene
  users ||--o{ idempotency_keys : envía
  users ||--o{ reports : pide
  users ||..o{ outbox_events : "genera, sin clave foránea"
  users {
    uuid id PK
    text email UK
    text password_hash
    bigint last_sequence "último evento"
  }
  sessions {
    uuid id PK
    timestamptz expires_at
    timestamptz revoked_at
  }
  refresh_tokens {
    bytea token_hash PK "nunca el token"
    timestamptz used_at
  }
  tasks {
    uuid id PK
    text title
    text status
    timestamptz created_at
    timestamptz started_at
    timestamptz completed_at
    integer version "nota ediciones cruzadas"
  }
  idempotency_keys {
    uuid user_id PK
    uuid idempotency_key PK
    bytea request_hash
    uuid task_id
  }
  reports {
    uuid id PK
    bigint sequence "hasta qué evento incluye"
    timestamptz expires_at
    jsonb result
  }
  outbox_events {
    bigint id PK
    uuid user_id
    bigint sequence
    text event_type
    jsonb payload "se borra al enviarse"
    timestamptz published_at
  }
```

`sign_in_attempts` va aparte: guarda un seudónimo del correo y la dirección, y no apunta a nadie.

```mermaid
erDiagram
  owners ||--o{ task_copies : tiene
  owners ||--o{ report_files : tiene
  owners {
    uuid id PK
    bigint last_sequence "último evento aplicado"
    boolean is_copy_complete
  }
  task_copies {
    uuid owner_id PK
    uuid task_id PK
    text title
    text status
    timestamptz created_at
    timestamptz completed_at
  }
  report_files {
    uuid report_id PK
    timestamptz created_at
  }
```

El worker no recibe el correo, el nombre ni la descripción de una tarea, porque no los necesita. La base también cuida las reglas: una tarea completada sin fecha de fin, dos reportes en marcha de la misma persona o un número de evento repetido no se pueden guardar, aunque el código se equivoque.

## Por dentro de cada servicio

```mermaid
flowchart LR
  presentation[presentation<br/>rutas y mensajes] --> application[application<br/>casos de uso y puertos]
  infrastructure[infrastructure<br/>PostgreSQL, argon2, JWT] --> application
  application --> domain[domain<br/>reglas puras]
```

Cada capa puede importar las que están más adentro, nunca al revés, y CI lo comprueba ([ADR 0006](adr/0006-clean-architecture-by-feature.md)). La API tiene estas capas dentro de cada funcionalidad: `accounts`, `tasks` y `reports`. El worker tiene una sola funcionalidad, así que lleva las capas sin esa carpeta. La web se ordena por funcionalidad, sin capas ([ADR 0012](adr/0012-web-data-layer.md)).

### Patrones, cada uno con su problema

| Patrón | Dónde | Qué problema resuelve |
|---|---|---|
| Transactional outbox | [`outbox-publisher.ts`](../api/src/core/outbox/outbox-publisher.ts) | Un corte entre guardar y avisar perdía el aviso |
| Unit of Work | [`kysely-tasks-unit-of-work.ts`](../api/src/features/tasks/infrastructure/kysely-tasks-unit-of-work.ts) | La tarea y su evento se guardan juntos, o no se guarda ninguno |
| Repository | [`tasks.ports.ts`](../api/src/features/tasks/application/tasks.ports.ts) y su implementación | Las reglas se prueban sin una base |
| Strategy | [`report_format.py`](../worker/src/taskflow_worker/infrastructure/report_format.py), con CSV y JSON | Un formato nuevo es una clase nueva, sin tocar el cálculo |
| Adapter | [`disk_report_files.py`](../worker/src/taskflow_worker/infrastructure/disk_report_files.py), argon2, JWT y RabbitMQ | Cambiar el disco por S3 no toca las reglas |
| Máquina de estados | [`task.ts`](../api/src/features/tasks/domain/task.ts) | Todos los pasos de una tarea están en un lugar. Una completada sin fecha de fin no compila |

### SOLID, en un ejemplo de cada letra

| Principio | Dónde se ve |
|---|---|
| Una sola responsabilidad | Un caso de uso por archivo: [`create-task.use-case.ts`](../api/src/features/tasks/application/create-task.use-case.ts) solo crea |
| Abierto a extender, cerrado a modificar | Los formatos del reporte: agregar uno no cambia los que hay |
| Sustitución | Los casos de uso corren igual con la base real y con la de las pruebas, porque las dos cumplen el mismo puerto |
| Interfaces pequeñas | [`clock.ts`](../api/src/shared/application/clock.ts) y [`id-generator.ts`](../api/src/shared/application/id-generator.ts) piden una sola cosa cada una |
| Inversión de dependencias | `application` declara lo que necesita y `infrastructure` lo cumple. Se conectan en [`tasks.feature.ts`](../api/src/features/tasks/tasks.feature.ts), a mano y a la vista |

### La web en cada pantalla

En computadora es una ventana sobre un fondo de cubos. En tabletas y teléfonos, hasta 860 píxeles de ancho, es una hoja blanca que llega a los bordes, con los cubos arriba: una franja detrás del encabezado, más alta en el ingreso y el registro. Ahí descarga solo ese recorte, de 27 kB en vez de 199. En un monitor grande crece sola, hasta 2,1 veces su tamaño, desde Chrome y Edge 140, Safari 26 y Firefox 158. En las versiones anteriores se queda en su tamaño normal.

Al ampliar con Ctrl y +, la web deja de crecer por su cuenta, así que en un monitor grande los primeros pasos casi no se notan. Los textos llegan al doble de su tamaño al 500 % o antes, y las pruebas lo comprueban en 2560 × 1305 y en 3840 × 2025.

### La primera carga

El ingreso, el registro, las tareas y el reporte tienen cada uno su HTML. Los escribe [un complemento de Vite](../web/vite.preload-pages.ts) al construir, y piden de una vez los archivos de su página. Con un solo HTML, el navegador los descubría recién al ejecutar el código principal: en una red lenta, el ingreso tardaba casi un segundo más. La portada entrega el del ingreso, que es donde termina quien llega sin sesión. Las demás direcciones reciben `index.html`, y después de la primera carga navega React Router.

### Con qué está hecho

| Pieza | Versión | Por qué esa |
|---|---|---|
| Node y TypeScript | 24 LTS y 6.0 | Node 24 tiene soporte hasta abril de 2028. TypeScript 7 todavía no sirve con el linter ([ADR 0010](adr/0010-typescript-6.md)) |
| Fastify, Zod y Kysely | 5, 4 y 0.29 | Zod valida cada petición, y de esos mismos esquemas sale el contrato OpenAPI. Kysely escribe SQL con tipos, sin esconderlo |
| Python | 3.14 | Con un año en uso. aio-pika, asyncpg y Pydantic |
| React, Vite y TanStack Query | 19, 8 y 5 | [ADR 0012](adr/0012-web-data-layer.md) |
| PostgreSQL | 18 | La 19 lleva pocos meses |
| RabbitMQ | 4.4 | Desde la 4.3 distingue un mensaje devuelto de uno que falló, y de eso depende no perder mensajes sanos ([ADR 0004](adr/0004-single-active-consumer.md)) |
| dbmate | 2.39 | Migraciones en SQL puro, la misma herramienta para las dos bases |

Las versiones exactas están en los `package-lock.json`, en `uv.lock` y en cada `Dockerfile`, con su huella.

## Lo que se promete hacia afuera

- **La API** cumple [`openapi.json`](../contracts/openapi.json), que se genera de los mismos esquemas que validan cada petición. CI falla si una ruta cambia y el contrato no.
- **Los eventos** cumplen los esquemas de [`contracts/events`](../contracts/events), y los dos servicios se prueban con los mismos ejemplos. Los [casos del promedio](../contracts/rules) también son compartidos, para que la pantalla y el reporte nunca den cifras distintas.
- **Los errores** tienen un solo formato, el de RFC 9457, con un código estable y un código de seguimiento que la pantalla muestra. Con él se encuentra lo que pasó en los registros de los tres servicios.
- **Versiones:** lo compatible entra en `v1`. Un cambio incompatible abriría `v2`, y `v1` avisaría con las cabeceras `Deprecation` y `Sunset` durante 6 meses.
