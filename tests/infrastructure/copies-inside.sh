#!/bin/sh
# Espera, como máximo 30 segundos, a que la copia del worker sea igual a las tareas de una persona en la API.
# Lo ejecuta copies_match (tests/infrastructure/tasks-requests.sh) dentro del contenedor de herramientas.
# Uso: sh tests/infrastructure/copies-inside.sh <identificador de la persona>
set -eu
umask 077
# shellcheck source=tests/infrastructure/databases.sh
. tests/infrastructure/databases.sh

for _ in $(seq 60); do
  tasks=$(as_api taskflow_api \
    "SELECT id, title, status, created_at, completed_at FROM tasks WHERE user_id = '$1' ORDER BY id")
  copies=$(as_worker taskflow_worker \
    "SELECT task_id, title, status, created_at, completed_at FROM task_copies WHERE owner_id = '$1' ORDER BY task_id")
  # Dos bases que no responden dan el mismo error, y eso no es tener las mismas tareas.
  if [ "$tasks" = "$copies" ] && [ "${tasks#*psql: error}" = "$tasks" ]; then
    printf '%s tasks, all equal\n' "$(printf '%s' "$tasks" | grep -c '' || true)"
    exit
  fi
  sleep 0.5
done
printf 'the API has:\n%s\nthe worker has:\n%s\n' "$tasks" "$copies"
