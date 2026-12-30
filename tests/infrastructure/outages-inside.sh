#!/bin/sh
# Lo que outages.sh necesita de las dos bases. Se ejecuta dentro del contenedor de herramientas.
# Uso: sh tests/infrastructure/outages-inside.sh situation | settle | catch-up | hold <sql> | more-time <reporte>
set -eu
umask 077
# shellcheck source=tests/infrastructure/databases.sh
. tests/infrastructure/databases.sh

# situation: lo que separa a la API del worker en este momento, entre todas las personas
situation() {
  tasks=$(as_api taskflow_api "SELECT id, user_id, title, status, created_at, completed_at FROM tasks")
  copies=$(as_worker taskflow_worker \
    "SELECT task_id, owner_id, title, status, created_at, completed_at FROM task_copies")
  # Una tarea que está igual en los dos lados sale dos veces. Las demás se cuentan una vez, por su identificador.
  different=$(printf '%s\n%s\n' "$tasks" "$copies" | sort | uniq -u | cut -d '|' -f 1 | sort -u | grep -c . || true)
  incomplete=$(as_worker taskflow_worker "SELECT count(*) FROM owners WHERE NOT is_copy_complete")
  waiting=$(as_api taskflow_api "SELECT count(*) FROM outbox_events WHERE published_at IS NULL")
  printf 'tasks that differ: %s, incomplete copies: %s, events to send: %s\n' "$different" "$incomplete" "$waiting"
}

# settle: espera a que no los separe nada, e imprime la última situación. Se rinde a los 30 segundos sin avanzar, y no a
# una hora fija: así se sabe cuánto tarda en un equipo lento, y el caso siguiente empieza sin restos de este.
settle() {
  answer=$(situation)
  progress_at=$(date +%s)
  while [ "$answer" != "tasks that differ: 0, incomplete copies: 0, events to send: 0" ] &&
    [ $(($(date +%s) - progress_at)) -lt 30 ]; do
    sleep 0.5
    previous=$answer
    answer=$(situation)
    if [ "$answer" != "$previous" ]; then progress_at=$(date +%s); fi
  done
  printf '%s\n' "$answer"
}

# catch_up: espera a que RabbitMQ atienda. Imprime la situación en ese momento, la final y los segundos entre las dos.
catch_up() {
  for _ in $(seq 240); do
    if nc -z -w 1 rabbitmq 5672 2> /dev/null; then break; fi
    sleep 0.5
  done
  back_at=$(date +%s)
  situation
  settle
  printf '%s\n' "$(($(date +%s) - back_at))"
}

# hold <sql>: bloquea con esa orden algo de la base del worker. Avisa cuando ya está bloqueado, y otra vez cuando el
# worker se queda esperándolo. Lo suelta al terminar este contenedor, porque PostgreSQL revisa si sigue ahí.
hold() {
  as_admin taskflow_worker "
    SET client_connection_check_interval = '100ms';
    BEGIN;
    $1;
    DO \$\$ BEGIN
      RAISE NOTICE 'held';
      WHILE NOT EXISTS (SELECT FROM pg_locks WHERE NOT granted) LOOP PERFORM pg_sleep(0.1); END LOOP;
      RAISE NOTICE 'the worker waits';
      PERFORM pg_sleep(60);
    END \$\$;"
}

# more_time <reporte>: dos minutos más antes de que la API lo dé por vencido
more_time() {
  as_admin taskflow_api "UPDATE reports SET expires_at = expires_at + interval '2 minutes' WHERE id = '$1'"
}

case "$1" in
  situation) situation ;;
  settle) settle ;;
  catch-up) catch_up ;;
  hold) hold "$2" ;;
  more-time) more_time "$2" ;;
  *)
    printf 'unknown order: %s\n' "$1" >&2
    exit 1
    ;;
esac
