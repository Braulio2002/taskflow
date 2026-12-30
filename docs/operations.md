# Operación

Qué hacer cuando algo falla, y cómo se cuidan los datos, las claves y las tablas. Los comandos se escriben en la carpeta del proyecto y con el sistema en marcha. En un servidor preparado con [`prepare-server.sh`](../infrastructure/linux/prepare-server.sh), `sudo taskflow-compose` reemplaza a `docker compose`.

## Qué pasa cuando algo falla

El sistema se recupera solo de casi todo. Cada fila se comprueba con una prueba que apaga, mata o borra esa parte.

| Si pasa esto | El sistema hace esto | Prueba |
|---|---|---|
| RabbitMQ no responde | Se sigue trabajando. Los eventos esperan en la base de la API y se reintentan, cada vez con más espera | `outages.sh` |
| Se borra el volumen de RabbitMQ | Las colas se crean otra vez. Lo que estaba en ellas falta, el worker lo nota por la numeración y pide una copia completa en el siguiente reporte | `outages.sh` |
| El worker muere a mitad de un reporte | Otro intento escribe el mismo archivo y reenvía el mismo resultado | `outages.sh` |
| El worker no contesta | A los 30 segundos el reporte figura como fallido, y se puede pedir otro | `outages.sh` |
| PostgreSQL cae | La web muestra el error con su código y «Reintentar». El worker conserva los mensajes que tenía, sin gastar un intento, y sigue solo cuando la base vuelve. No hay que reiniciarlo | `restart.sh`, `outages.sh` |
| Llega un mensaje mal formado, o uno falla 3 veces | Va a la cola de mensajes muertos, y los demás siguen | Pruebas del worker |
| Falta el archivo de un reporte listo | Responde `410`, y la pantalla ofrece generar otro | Pruebas de la API |
| Se apaga con `docker compose down` | Cada servicio termina lo que tiene, cierra y se va. Los eventos sin enviar quedan guardados | `restart.sh`, `outages.sh` |

Los scripts están en [`tests/infrastructure/`](../tests/infrastructure). No hay *circuit breaker* ni *bulkhead* porque ningún servicio llama a otro: la cola ya separa sus fallos.

## Cómo mirar el sistema

```bash
docker compose ps
docker compose logs --follow api worker
docker compose exec api wget -qO- http://127.0.0.1:3000/metrics
```

- **Un error en la pantalla trae un código**, como `7F3A-91C2`. `bash scripts/demo/follow-code.sh 7F3A-91C2` muestra lo que hicieron los tres servicios con esa petición.
- **Los registros** son JSON, una línea por hecho. Los de `"channel":"security"` son los de seguridad: cuentas creadas, ingresos y fallos, límites alcanzados, sesiones cerradas, cookies reutilizadas, tokens rechazados y peticiones desde otro sitio. Los borrados de cuentas no están ahí: su constancia es [la lista de cuentas borradas](#borrar-una-cuenta).
- **Las métricas** solo se ven desde dentro: Nginx no las publica.

| Métrica | Para qué |
|---|---|
| `http_request_duration_seconds` | Peticiones, errores y duración de cada ruta |
| `taskflow_outbox_pending_events` y `taskflow_outbox_oldest_pending_event_seconds` | Cuántos eventos faltan enviar, y hace cuánto espera el más antiguo |
| `taskflow_dead_letters` | Mensajes que nadie pudo procesar |
| `taskflow_recent_reports` | Reportes de la última hora: listos, fallidos y en marcha |
| `taskflow_database_connections` | Conexiones en uso y peticiones que esperan una |
| `taskflow_dependency_up` | Si responden PostgreSQL y RabbitMQ |

## Objetivos y avisos

Se promete que el **99.5 %** de las peticiones responda sin error del servidor, y que el **99 %** de los reportes esté listo en 30 segundos. Si en 30 días se gasta ese margen, se arregla la estabilidad antes de agregar funciones.

Compose no trae un sistema de avisos. En el diseño para AWS, cada aviso está [definido como código](aws.md#objetivos-y-alarmas), con qué hacer en su propia tabla. En un equipo con Compose:

| Aviso | Qué mirar | Qué hacer |
|---|---|---|
| Un evento lleva más de 60 segundos sin salir | `docker compose ps rabbitmq` y los registros de la API | Encender RabbitMQ. No hay que reenviar nada: los eventos salen solos y en orden |
| Hay mensajes muertos | `docker compose run --rm dead-letters` dice el motivo, sin sacarlos de la cola | Corregir la causa. La persona afectada recibe una copia completa en su siguiente reporte. La excepción es `account.deleted`: hay que [enviarlo otra vez](#borrar-una-cuenta) |
| Más del 1 % de los reportes falla | Los registros del worker, y `docker stats` por si le falta memoria | Reiniciarlo con `docker compose restart worker` no pierde nada |
| Muchos errores `5xx` | Los registros de la API y `docker compose ps postgres` | Si empezó con un cambio de versión, volver a la anterior |
| Las respuestas tardan | Las consultas de la sección siguiente | Una consulta lenta se corrige con un índice; las conexiones agotadas, con otra copia: `docker compose up --detach --scale api=2` |

## La base, por dentro

Para consultar la base se entra con el usuario administrador, que solo existe dentro de su contenedor:

```bash
docker compose exec postgres sh -c 'PGPASSWORD=$(cat /run/secrets/postgres_admin) psql --username postgres --dbname taskflow_api'
```

```sql
-- Las consultas que más tiempo se llevan
SELECT calls, round(mean_exec_time::numeric, 1) AS mean_ms, left(query, 80) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;

-- Quién bloquea a quién
SELECT pid, pg_blocking_pids(pid) AS blocked_by, now() - query_start AS waiting, left(query, 80) AS query
FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;

-- Conexiones de cada servicio
SELECT datname, state, count(*) FROM pg_stat_activity WHERE datname LIKE 'taskflow%' GROUP BY 1, 2;

-- Espacio y filas muertas de cada tabla
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum, pg_size_pretty(pg_total_relation_size(relid)) AS size
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
```

- **Cada servicio tiene un tope:** 40 conexiones la API y 10 el worker, 5 segundos por consulta y 3 esperando un bloqueo.
- **El mantenimiento es el de PostgreSQL:** autovacuum limpia y actualiza estadísticas solo. Si las filas muertas superan a las vivas, `VACUUM (ANALYZE) <tabla>;`. Un índice inflado se rehace sin detener nada con `REINDEX INDEX CONCURRENTLY <índice>;`.
- **Lo que ya no hace falta se borra cada día:** reportes y eventos de más de 30 días, y sesiones, intentos y claves de envío vencidos.

## Respaldar y restaurar

Se respaldan las cuentas y las tareas, cifradas con [`age`](https://age-encryption.org) para una clave pública. Lo demás es temporal o se vuelve a generar.

1. En otro equipo, `age-keygen -o clave-privada.txt`. Ese archivo no se copia al servidor: sin él, nadie abre un respaldo, tampoco quien opera.
2. La clave pública, que empieza con `age1`, va en `.env` como `TASKFLOW_BACKUP_RECIPIENT`. En un servidor, en `/etc/taskflow/server.env`.
3. Para respaldar:

   ```bash
   docker compose run --rm backup
   ```

4. Para volver a uno. La clave entra por la entrada estándar, y nunca queda en el historial de la consola:

   ```bash
   docker compose run --rm -T restore <archivo> < clave-privada.txt
   docker compose run --rm delete-account --repeat
   ```

**En un servidor** los archivos están en `/var/lib/taskflow/backups`. La clave se pega cuando la espera, y no se muestra ni se guarda. Es la línea que empieza con `AGE-SECRET-KEY-1`:

```bash
sudo ls /var/lib/taskflow/backups
read -rs key && printf '%s\n' "$key" | sudo taskflow-compose run --rm -T restore <archivo>; unset key
sudo taskflow-compose run --rm delete-account --repeat
```

Si el respaldo viene de otro equipo, primero se deja en esa carpeta, con su `.sha256`, a nombre de `taskflow`:

```bash
sudo install -o taskflow -g taskflow -m 0600 <archivo> <archivo>.sha256 /var/lib/taskflow/backups/
```

Restaurar reemplaza todo en una transacción: si algo falla, no cambia nada. Cierra las sesiones, y cada persona recibe una copia completa en su siguiente reporte. **El segundo comando es obligatorio:** borra otra vez las cuentas que pidieron irse después de ese respaldo.

| | En un servidor | En el diseño para AWS |
|---|---|---|
| Se pierde como máximo (RPO) | 24 horas: hay un respaldo cada noche | 5 minutos |
| Se vuelve a atender en (RTO) | 1 hora | 1 hora |

En un servidor, los respaldos quedan en el mismo equipo 30 días, y el más nuevo se conserva siempre. Con Compose en un equipo propio no vencen: se borran a mano. **Falta copiarlos fuera**, y eso hay que resolverlo antes de abrirlo al público.

**El servidor no envía avisos, así que hay que mirar si los respaldos salen.** Una vez por semana, y siempre antes de actualizar:

```bash
sudo systemctl status taskflow-backup.service taskflow-cleanup.service --no-pager
```

Bien es `inactive (dead)` con `status=0/SUCCESS` en las dos. Si el respaldo de la noche falló, la primera figura como `failed`, con su motivo. La segunda corre a las 04:00 y también queda en `failed` si no hay un respaldo de las últimas 24 horas. Las causas más comunes son `TASKFLOW_BACKUP_RECIPIENT` vacío en `/etc/taskflow/server.env`, el disco lleno o la base apagada. Con la causa corregida, `sudo taskflow-compose run --rm backup` hace uno en el momento.

**Con los respaldos se copia también la lista de cuentas borradas.** Está en su propio volumen y no va dentro de ningún respaldo. Sin ella, las cuentas que pidieron irse volverían con los datos y nadie lo sabría. La copia nueva reemplaza a la anterior solo si salió bien:

```bash
docker compose run --rm --no-deps -T --entrypoint cat delete-account /deletions/accounts.log > accounts.log.new &&
  mv accounts.log.new accounts.log
```

En un equipo nuevo se devuelve antes de repetir los borrados. Este comando reemplaza la lista que haya, así que no se usa donde ya existe una más reciente:

```bash
docker compose run --rm --no-deps -T --entrypoint sh delete-account -c 'cat > /deletions/accounts.log' < accounts.log
```

Si la lista no está, `delete-account --repeat` termina con error, para no confundir una lista perdida con una vacía. Si nunca se borró una cuenta, no hay nada que repetir.

`tests/infrastructure/backup.sh` respalda, cambia los datos, restaura y compara. También hace fallar un respaldo y una restauración a la mitad, y comprueba que no dejan nada a medias.

## Borrar una cuenta

Quien quiere irse lo pide, y quien opera ejecuta:

```bash
docker compose run --rm delete-account
```

Pide el correo dos veces y muestra cuántas tareas se van. Borra la cuenta, sus sesiones, sus tareas y sus reportes en los dos servicios, y anota solo su identificador, para repetir el borrado si se restaura un respaldo.

Esa lista es la constancia de los borrados: una línea por cuenta, con la fecha y el identificador, sin correo ni nombre. El registro de seguridad `account.deleted` sale solo en la consola donde se ejecuta la tarea, y no queda en `docker compose logs`. Para leer la lista:

```bash
docker compose run --rm --no-deps -T --entrypoint cat delete-account /deletions/accounts.log
```

El worker se entera por un evento, `account.deleted`. Si ese evento termina entre los mensajes muertos, ningún reporte posterior lo corrige, porque esa persona ya no pide ninguno. Después de arreglar la causa se envía otra vez, con el `eventId` que muestra `dead-letters`:

```sql
UPDATE outbox_events SET published_at = NULL, payload = '{}'
WHERE event_type = 'account.deleted' AND event_id = '<eventId>';
```

El mensaje muerto dura 7 días, y la fila del evento, 30. Si ya no están, o la respuesta es `UPDATE 0`, se borra a mano en la base del worker, con el identificador que está en la lista. Los archivos de sus reportes se borran solos a los 30 días:

```sql
DELETE FROM task_copies WHERE owner_id = '<identificador>';
```

## Cambiar las claves

Las claves se crean solas y no hay que cambiarlas por rutina. Se cambian si alguien pudo verlas. Cada nombre es un archivo:

| Clave | Quién la usa | Al cambiarla |
|---|---|---|
| `jwt_signing_key` | API | Los tokens entregados dejan de valer en el momento. La web pide otro sin que se note |
| `postgres_api`, `postgres_worker`, `postgres_migrations` | Cada servicio, para entrar a su base | Nada visible |
| `rabbitmq_api`, `rabbitmq_worker`, `rabbitmq_operator` | Cada servicio, para entrar a la cola | Nada visible |

Se borran las que haya que cambiar y se vuelve a levantar. Las demás se conservan:

```bash
docker compose run --rm secrets -c 'cd /secrets/originals && rm jwt_signing_key postgres_api'
docker compose up --detach --force-recreate --wait
```

El sistema deja de atender mientras se reinicia, uno o dos minutos. No se pierden datos. **`postgres_admin` no se cambia así:** PostgreSQL la guardó al crearse, y borrar su archivo deja al sistema sin poder entrar. Primero se cambia en la base, con `\password postgres` dentro de la [consola del administrador](#la-base-por-dentro). Después se escribe la misma en su archivo, sin que quede en el historial, y se vuelve a levantar:

```bash
read -rs key && printf '%s' "$key" | docker compose run --rm -T secrets -c 'cat > /secrets/originals/postgres_admin'; unset key
docker compose up --detach --wait
```

Si las dos no coinciden, el arranque se detiene con «PostgreSQL rejected the administrator password». Los datos siguen ahí: basta con repetir el segundo paso con la clave correcta. `docker compose down -v` no lo arregla: borra todos los datos.

Para cerrar además **todas las sesiones**, por ejemplo tras una filtración, se cambia `jwt_signing_key` y se ejecuta:

```sql
UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL;
```

En el diseño para AWS los pasos son otros: están en [su propia guía](aws.md#cambiar-las-claves).

## Cambiar las tablas

Las migraciones están en [`database/`](../database), una carpeta por base. Se aplican solas en cada arranque, antes que los servicios.

1. **Crear.** Un archivo nuevo, `<fecha>_<verbo>_<qué>.sql`, con su parte `-- migrate:up` y su `-- migrate:down`. Una migración ya publicada no se edita.
2. **Probar.** `bash tests/infrastructure/migrations.sh` las aplica, las revierte y las vuelve a aplicar en una base vacía.
3. **Aplicar.** `docker compose up --build`. Para ver cuáles faltan, `docker compose run --rm migrations /tools/migrate.sh status`.
4. **Revertir la última.** `docker compose run --rm migrations /tools/migrate.sh rollback api`, o `worker`. Si borra una columna, sus datos no vuelven: antes, un respaldo.

Durante una actualización conviven la versión vieja y la nueva, así que un cambio que rompe se hace en dos entregas: primero se agrega lo nuevo y se copian los datos; cuando nadie usa lo viejo, se quita.

## Preparar un servidor

Un Ubuntu 24.04 con el repositorio clonado. El script instala Docker y Nginx, crea el usuario `taskflow` y las tareas de cada noche, y deja el sistema en marcha ([ADR 0013](adr/0013-linux-server.md)). Con `--dry-run` solo dice qué cambiaría:

```bash
sudo bash infrastructure/linux/prepare-server.sh --domain <dominio>
```

El dominio ya tiene que apuntar al equipo, y el puerto 80 estar abierto. Sin `--domain` usa un certificado propio, que el navegador no reconoce. Después faltan dos cosas:

1. Escribir la clave pública de los respaldos en `TASKFLOW_BACKUP_RECIPIENT`, dentro de `/etc/taskflow/server.env`, y ejecutar otra vez el script.
2. Agregar a quien va a operar: `sudo usermod -aG taskflow-operators <usuario>`. Puede reiniciar el servicio y ver su estado y sus registros. Lo demás de esta guía pide ser administrador.

## Actualizar y volver atrás

En un servidor, primero se anota la versión que está en marcha y se hace un respaldo. Después, `git pull` y el script, que solo cambia lo que hace falta:

```bash
git rev-parse --short HEAD
sudo taskflow-compose run --rm backup
git pull
sudo bash infrastructure/linux/prepare-server.sh
```

La versión nueva se construye con la anterior atendiendo. Si no se puede construir, el script termina con error y todo sigue como estaba. Si se construye, el corte es lo que tardan en arrancar los contenedores que cambian.

Después se comprueba sin crear nada en la base:

```bash
sudo systemctl status taskflow.service --no-pager
sudo taskflow-compose ps
curl --fail --silent --show-error --output /dev/null https://<dominio>/ && echo ok
```

El servicio figura como `active`, todos los contenedores como `healthy`, y la página responde. Por último, ingresar y pedir un reporte, que recorre los dos servicios.

`tests/infrastructure/check.sh` no sirve aquí: es para una copia que se puede borrar. Crea cuentas y no las quita, y una de sus pruebas inventa direcciones que la web de un servidor sí cree cuando llegan desde el propio equipo, así que falla aunque todo esté bien.

Se vuelve atrás si el script dice que no pudo aplicar la versión, si una comprobación falla, si crecen los errores `5xx` o si dejan de salir reportes: `git checkout <versión anotada>` y el mismo script. Antes de la siguiente actualización, `git switch main`. Como las migraciones solo agregan, la versión anterior funciona con las tablas nuevas.
