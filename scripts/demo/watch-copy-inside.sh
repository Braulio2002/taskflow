#!/bin/sh
# Compara las dos bases una vez por segundo. Lo ejecuta watch-copy.sh dentro del contenedor de herramientas.
set -eu
umask 077
# shellcheck source=tests/infrastructure/databases.sh
. tests/infrastructure/databases.sh
trap 'exit 0' INT TERM

# De cada tarea, su identificador y un resumen de lo que el worker debe tener igual. Los títulos no se muestran.
summary() {
  printf "SELECT %s || ' ' || md5(concat_ws('|', %s, title, status, created_at, completed_at)) FROM %s" "$1" "$2" "$3"
}
TASKS=$(summary id user_id tasks)
COPIES=$(summary task_id owner_id task_copies)

started_at=$(date +%s)
elapsed=0
while [ "$elapsed" -le "$1" ]; do
  as_api taskflow_api "$TASKS" > api.txt
  as_worker taskflow_worker "$COPIES" > worker.txt
  waiting=$(as_api taskflow_api 'SELECT count(*) FROM outbox_events WHERE published_at IS NULL')
  if grep -q 'psql: error' api.txt worker.txt; then
    printf '%4s s   La base de datos no responde\n' "$elapsed"
  else
    # Lo que está igual en los dos lados sale dos veces, y no cuenta.
    different=$(sort api.txt worker.txt | uniq -u | cut -d ' ' -f 1 | sort -u | grep -c '' || true)
    printf '%4s s   API: %5s tareas   Worker: %5s   Eventos por enviar: %4s   Tareas distintas: %s\n' \
      "$elapsed" "$(grep -c '' api.txt || true)" "$(grep -c '' worker.txt || true)" "$waiting" "$different"
  fi
  sleep 1
  elapsed=$(($(date +%s) - started_at))
done
