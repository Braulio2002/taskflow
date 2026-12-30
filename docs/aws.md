# TaskFlow en AWS

Este es el diseño de cómo correría TaskFlow en AWS. **No se ha desplegado nada**: no hay cuenta ni gasto. El código está en `infrastructure/aws/` y CI comprueba su formato, su validez y su seguridad. Las decisiones están en el [ADR 0014](adr/0014-aws.md).

## Lo que falta antes de desplegar

La aplicación de hoy no funcionaría completa en este diseño. En orden:

1. **Adaptador de S3 para los reportes, en la API y en el worker.** Hoy se guardan en una carpeta ([ADR 0005](adr/0005-report-files-in-a-store.md)) y en AWS cada tarea tiene la suya. Sin el adaptador, un reporte se genera pero no se puede descargar. El bucket, los permisos y la variable `REPORTS_BUCKET` ya están.
2. **TLS hacia la cola.** Amazon MQ solo acepta AMQPS (puerto 5671). La API y el worker se conectan hoy sin TLS y no tienen variable para cambiarlo. Sin esto no entran a la cola.
3. **Las migraciones.** `infrastructure/tools/migrate.sh` tiene fijos el nombre del servidor (`postgres`) y la conexión sin TLS.
4. **Los roles de la base.** `infrastructure/postgres/roles.sql` espera un superusuario y RDS no lo da. Se probó en local con un usuario sin ese permiso: no pudo crear las bases ni fijar tres ajustes de registro.
5. **El pipeline de despliegue.** CI construye las imágenes, pero no las publica en ECR ni despliega.
6. **Borrar una cuenta.** La tarea `delete-account` de Compose pregunta el correo y anota el identificador en un volumen. En AWS falta una que lo reciba sin preguntar y guarde esa lista fuera de RDS, por ejemplo en S3. Sin la lista, restaurar un respaldo devuelve las cuentas borradas. Tampoco hay con qué cerrar todas las sesiones ni volver a enviar un `account.deleted`: a la base no se entra desde fuera de la red.

El TLS hacia la base **no pide código**. Con `PGSSLMODE=verify-full` y el certificado de RDS, las imágenes de la API y del worker se conectaron cifradas a un PostgreSQL local con TLS. Con RDS real no se ha probado.

## Diagrama

```mermaid
flowchart TB
    user([Persona]) -->|HTTPS| waf[WAF] --> alb[Balanceador, 2 zonas]
    subgraph vpc [Red privada en 2 zonas, sin salida a internet]
        web[web: Nginx, 2 tareas]
        api[api: 2 tareas y colector de métricas]
        worker[worker: 2 tareas]
        db[(RDS PostgreSQL con réplica)]
        mq[[Amazon MQ, RabbitMQ 4.3]]
    end
    alb -->|/api/*| api
    alb -->|todo lo demás| web
    api --> db
    worker --> db
    api <--> mq
    worker <--> mq
    worker -->|escribe| s3[(S3: reportes)]
    api -->|lee| s3
    api -->|métricas y registros| cw[CloudWatch y alarmas] --> sns[Correo]
```

Las tareas piden sus imágenes a ECR y sus claves a Secrets Manager por puntos de enlace privados.

La entrada, la base y la cola van cifradas. **Entre el balanceador y las tareas va HTTP**, dentro de la red privada: TLS termina en el balanceador, y los grupos de seguridad solo lo dejan llegar a él.

## Por qué cada servicio

| Servicio | Por qué | Qué se descartó |
|---|---|---|
| ECS Fargate en ARM | Las mismas imágenes de Compose, sin servidores que parchar. ARM cuesta 20 % menos y CI ya construye en ARM | EKS: demasiado para tres servicios. Lambda: el worker espera mensajes todo el tiempo |
| Balanceador (ALB) | Termina TLS, redirige el puerto 80 y mueve el tráfico poco a poco. Manda `/api/*` directo a la API | Pasar la API por Nginx: pide cambiar la web y descubrir servicios |
| WAF | Los dos límites por dirección que en Compose hace Nginx: 120 peticiones por minuto para registro e ingreso, y 1800 para toda la API | Sin límite |
| Cifrado de registros | Los de las tareas y la base usan la clave KMS. Los accesos al balanceador van a un bucket aparte con las claves de S3, porque ALB no admite otra. **Guardan la IP y la dirección completa, con lo que se buscó**, y ALB no permite quitarlo: el bucket es privado y se vacía a los 30 días | Sin registro de accesos |
| RDS PostgreSQL 18 con réplica | Respaldo, cifrado y cambio de zona sin trabajo | Aurora: más caro para este tamaño. PostgreSQL en contenedor: los respaldos serían nuestros |
| Amazon MQ, un nodo | Es el mismo RabbitMQ, sin cambiar código de mensajes | SQS y SNS: otro adaptador y otra forma de ordenar. Tres nodos: unos 240 USD más al mes |
| S3 con clave KMS propia | Lo leen todas las tareas. Los archivos se borran a los 30 días | EFS: no pide código, pero cuesta más y es otro sistema de archivos que cuidar |
| Secrets Manager | Las claves no quedan en la imagen. En el estado de Terraform queda una sola, la de administración del broker, y por eso va cifrado y en un bucket privado ([ADR 0014](adr/0014-aws.md)). RDS rota la suya | Parameter Store: sin rotación de RDS |
| Puntos de enlace privados | Las tareas no tienen salida a internet | NAT en 2 zonas: unos 73 USD al mes contra 58, y abre la salida |

Dos detalles:

- Fargate entrega las claves como variables de entorno. Un contenedor de inicio las escribe en `/run/secrets`, donde la aplicación ya las lee ([ADR 0009](adr/0009-secrets-on-first-start.md)).
- La topología de RabbitMQ se carga por su API de administración, desde el mismo archivo que usa Compose. Se probó contra RabbitMQ 4.3.9 en local. **Falta confirmar que Amazon MQ acepte `POST /api/definitions`**: su documentación no lo dice.

Del colector llegan a CloudWatch las métricas de negocio: eventos sin salir, mensajes sin procesar y reportes. Las peticiones, errores y duración se miden en el balanceador. El colector descarta el resto de `/metrics`: aunque no sea una métrica declarada, llegaría como texto y se cobra por GB.

## Objetivos y alarmas

| Objetivo o señal | Alarma | Qué hacer |
|---|---|---|
| 99.5 % de peticiones sin error, caída rápida | `availability-fast`: más de 7.2 % de errores 15 min | Mirar el despliegue reciente y volver atrás. Revisar `/taskflow/api` y el estado de RDS |
| 99.5 %, caída lenta | `availability-slow`: más de 3 % durante 6 h | Buscar en los registros el error repetido y abrir una corrección |
| 95 % de todas las respuestas bajo 300 ms. Lo que se escribe (NFR-02) se mide aparte, con k6 | `latency`: p95 sobre 0.3 s por 5 min | Revisar consultas lentas en los registros de RDS, conexiones y CPU |
| 99 % de reportes listos en 30 s | `reports-late-or-failed`: más de 1 % tarde o fallidos en la última hora | Revisar `/taskflow/worker` y la cola de eventos |
| La cola recibe los eventos | `outbox-stuck`: un evento lleva más de 60 s, o no llegan datos | Revisar el broker y los registros de la API. Los eventos no se pierden: salen al volver la cola |
| Nada queda sin procesar | `worker.events.dead` y `api.results.dead`: hay un mensaje, o no llegan datos, por 3 min | Lanzar la tarea `dead-letters`, leer el motivo y corregir la causa. La copia completa repara el resto en el siguiente reporte, salvo un `account.deleted` (punto 6 de lo que falta). La alarma se apaga cuando los mensajes vencen, a los 7 días |
| Espacio en la base | `database-storage`: menos de 4 GB | RDS crece solo hasta 100 GB. Buscar qué creció |

`deploy-errors` (más de 2 % por 2 min) solo sirve para volver atrás durante un despliegue, y no envía correo.

## Despliegue

Primera vez:

1. Crear el bucket del estado y el certificado de ACM.
2. `terraform init -backend-config="bucket=..." -backend-config="region=..."`.
3. Crear los repositorios (`apply -target=aws_ecr_repository.main`) y publicar las imágenes. Las variables piden un digest aunque todavía no se use.
4. `terraform apply`. La API y el worker fallan hasta el paso 5. ECS puede dar su despliegue por fallido y dejar de lanzar tareas.
5. Lanzar `migrations` y después `topology` con `aws ecs run-task`. La red de cada una sale en `run_task_network`.
6. Volver a desplegar los dos: `aws ecs update-service --cluster taskflow --service api --force-new-deployment`, y lo mismo con `worker`.
7. Apuntar el dominio a `balancer_dns_name`, confirmar el correo de las alarmas y pasar las pruebas de humo.

Cada versión:

1. Publicar las imágenes y anotar sus digest. Se despliega el mismo artefacto que CI probó. Revisar que las alarmas estén en verde: si una ya suena al empezar, ECS no mira ninguna y no hay vuelta atrás automática.
2. `terraform apply -target=aws_ecs_task_definition.migrations`, lanzarla y esperar que termine con código 0. Las migraciones solo agregan, así que la versión anterior sigue funcionando.
3. `terraform apply`. La API nueva recibe 10 % de las peticiones 10 minutos y luego todas. El trabajo en segundo plano no se reparte así: lee las respuestas del worker desde que arranca, y publica eventos recién cuando se apagan las tareas viejas, porque publica una sola ([ADR 0002](adr/0002-queue-with-transactional-outbox.md)). La web cambia de una vez. El worker se reemplaza copia por copia.
4. Esperar. `terraform apply` termina antes que el despliegue, y mientras tanto responde la versión anterior. El último de cada servicio tiene que quedar en `SUCCESSFUL`:

   ```bash
   aws ecs list-service-deployments --cluster taskflow --service api
   ```

5. Pruebas de humo.

**Pruebas de humo:** la página abre; `GET /api/v1/tasks` sin sesión responde 401; con una cuenta de prueba, ingresar, crear una tarea, pedir un reporte y descargarlo; cada servicio tiene 2 tareas en marcha con el digest nuevo (`aws ecs describe-tasks`); las alarmas siguen en verde, y `outbox-stuck` se mira otra vez cuando ya no quedan tareas viejas: si la versión nueva no publica, se nota recién ahí y la vuelta atrás es a mano.

**Vuelta atrás automática:** en la API la disparan `deploy-errors`, `latency`, `outbox-stuck` y `api.results.dead`. En la web, las dos primeras. En el worker, el fallo de arranque o `worker.events.dead`.

**Vuelta atrás a mano:** una API o una web que no arranca no recibe tráfico, así que ninguna alarma del balanceador suena y el despliegue puede quedar en marcha. Se detiene con `aws ecs stop-service-deployment --service-deployment-arn <arn> --stop-type ROLLBACK`. Si el despliegue ya terminó, se aplican otra vez los digest anteriores.

**Abortar** si: la migración no termina con 0; un despliegue no llega a `SUCCESSFUL` en 40 minutos; una prueba de humo falla; suena una alarma dentro de los 30 minutos siguientes.

## Cambiar las claves

Subir `secrets_version` y aplicar solo las cambia en Secrets Manager. Falta que las tomen la base, la cola y las tareas, y eso pide un corte de unos minutos:

1. Subir `secrets_version` y `terraform apply`. Cambian las siete claves generadas. La del administrador de la base la rota RDS. La del broker no cambia: Terraform tendría que crearlo de nuevo.
2. Detener la API y el worker: `aws ecs update-service --cluster taskflow --service api --desired-count 0`, y lo mismo con `worker`. Con las claves viejas ya no podrían abrir conexiones nuevas. Sonarán las alarmas que esperan datos.
3. Lanzar `migrations`, que las cambia en la base, y `topology`, que las cambia en la cola.
4. Volver a `--desired-count 2` en los dos: cada tarea lee sus claves al arrancar. Después, las pruebas de humo.

## Recuperación

| Falla | Se pierde como máximo (RPO) | Vuelve en (RTO) |
|---|---|---|
| Una tarea que termina | Nada | ECS la reemplaza en segundos o pocos minutos |
| Un worker en marcha que no avanza, por ejemplo sin su base | Nada | Hasta 12 minutos. Espera a propósito, para no gastar los intentos de los mensajes ([ADR 0004](adr/0004-single-active-consumer.md)). Mientras tanto, los reportes vencen y se pueden pedir otra vez |
| La zona de la base | Nada: la réplica es síncrona | 60 a 120 s, según AWS |
| Datos borrados o dañados | 5 minutos, con 7 días de respaldo | Restaurar en una base nueva. Antes de abrirla, borrar otra vez las cuentas que lo pidieron y cerrar las sesiones, que es el punto 6 de lo que falta. Objetivo: 1 hora, sin ensayar |
| El broker o su zona | Los mensajes en la cola. Los eventos salen de la base y el worker pide la copia si ve un salto | Crear otro y cargar la topología. Objetivo: 30 minutos, sin ensayar |
| Toda la región | No está cubierto | No está cubierto |

## Costo mensual estimado

Región us-east-1, precios públicos bajo demanda consultados el 29/12/2026 en la [lista de precios de AWS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json), 730 horas al mes. us-east-1 es de las más baratas. Desde Perú agrega latencia, que no se ha medido.

| Servicio | Supuesto | USD al mes |
|---|---|---|
| Fargate ARM | 6 tareas, 2.5 vCPU y 5 GB en total | 72 |
| Amazon MQ | `mq.m7g.medium` (0.1367 por hora) y hasta 200 GB | 120 |
| RDS PostgreSQL | `db.t4g.micro` con réplica y 20 GB | 28 |
| Balanceador | 1 unidad de capacidad en promedio | 22 |
| IPv4 públicas | 2 del balanceador | 7 |
| Puntos de enlace | 4 en 2 zonas | 58 |
| Secrets Manager | 9 claves | 4 |
| WAF | La lista (5), 2 reglas (1 cada una) y 1 millón de peticiones (0.60) | 8 |
| CloudWatch | 5 GB de registros, 6 métricas y 19 métricas en alarmas | 6 |
| KMS, S3 y ECR | Pocos GB | 2 |
| **Total** | | **unos 327** |

No incluye la salida de datos, el dominio ni los impuestos.

`mq.m7g.medium` es el tamaño que AWS marca para evaluación. El de producción, `mq.m7g.large`, sube el total unos 100 USD. Se cambia con la variable `mq_instance_type`.
