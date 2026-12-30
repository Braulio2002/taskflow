#!/usr/bin/env bash
# Pruebas de carga (NFR-01, NFR-02 y NFR-03) y techos de la cola y de los reportes (ADR 0004), contra una copia aparte
# del sistema que se borra al terminar, también si algo falla. Termina con error si no se cumple una meta.
# Uso: bash tests/load/run.sh
set -euo pipefail
# Git Bash en Windows no debe traducir las rutas que son de los contenedores.
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."

export COMPOSE_PROJECT_NAME=taskflow-load
export COMPOSE_PATH_SEPARATOR=:
export COMPOSE_FILE=docker-compose.yml:tests/load/docker-compose.load.yml
export TASKFLOW_PORT=8091
# Los topes por persona no dejarían pedir tantas veces. No se cambia ningún otro límite.
export TASKFLOW_REQUESTS_PER_MINUTE=100000
export TASKFLOW_TASKS_PER_PERSON=100000
export TASKFLOW_REPORTS_PER_HOUR=100000
# Cuánto se mira pasar los eventos por la cola.
QUEUE_SECONDS=60
LOAD_PASSWORD=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
export LOAD_PASSWORD

# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/containers.sh
. tests/infrastructure/containers.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

ANSWERS=$(mktemp -d)
remove_copy() { docker compose --profile tasks down --volumes --remove-orphans > "$ANSWERS/down.log" 2>&1; }
cleanup() {
  remove_copy || cat "$ANSWERS/down.log"
  rm -rf "$ANSWERS"
}
trap cleanup EXIT

# run_k6 <script>: corre k6 dentro de la red de la copia y anota la memoria máxima que usó
run_k6() {
  local status=0
  # shellcheck disable=SC2016 # las variables son de la consola del contenedor
  docker compose run --rm --no-deps -T --entrypoint sh k6 -c \
    'k6 run --quiet "$0"; status=$?; echo "k6-memory-peak $(cat /sys/fs/cgroup/memory.peak)"; exit $status' "$1" \
    > "$ANSWERS/k6.log" 2>&1 || status=$?
  grep -v '^k6-memory-peak' "$ANSWERS/k6.log" || true
  grep '^k6-memory-peak' "$ANSWERS/k6.log" >> "$ANSWERS/k6-memory" || true
  return "$status"
}

# sql <base> <consulta>: la consulta, con el usuario administrador de la copia
sql() {
  in_tools ". tests/infrastructure/databases.sh && as_admin $1 \"$2\"" 2> "$ANSWERS/sql.log" || cat "$ANSWERS/sql.log"
}

# durability <cambio>: cambia en toda la copia si cada confirmación espera al disco
durability() { sql postgres "ALTER SYSTEM $1; SELECT pg_reload_conf()" > "$ANSWERS/durability.log"; }

# Salta los eventos que no alcanzaron a pasar: los que la API no envió y los que esperan en la cola. Si quedara alguno, la
# carga mediría cuánto tarda en vaciarse lo que dejó la preparación. El worker nota el hueco en la numeración y, al pedir
# un reporte, recibe todas las tareas de nuevo (ADR 0003). Con la API detenida no queda ningún envío a medias.
skip_backlog() {
  docker compose stop api > "$ANSWERS/api.log" 2>&1
  sql taskflow_api 'UPDATE outbox_events SET published_at = now(), payload = NULL WHERE published_at IS NULL' \
    > "$ANSWERS/skip.log"
  docker compose exec -T rabbitmq rabbitmqctl --quiet purge_queue -p taskflow worker.events >> "$ANSWERS/skip.log" 2>&1
  docker compose start api >> "$ANSWERS/api.log" 2>&1
  expect_equal "the API is back" "healthy" "$(wait_for api '{{.State.Health.Status}}' '^healthy$')"
  expect_equal "and nothing is left to go through the queue" "0" "$(events_behind)"
}

# Con la cola apagada, los eventos esperaron en la base de la API. Al encenderla se mide cuántos por segundo salen de la
# API y cuántos aplica el worker, con las horas que guardan las dos bases. En un disco lento no alcanzan a pasar todos
# en la ventana: se mide lo que pasó y el resto se salta.
measure_queue() {
  local events applied=0 sent last end
  events=$(sql taskflow_api 'SELECT count(*) FROM outbox_events WHERE published_at IS NULL')
  docker compose start rabbitmq > "$ANSWERS/start.log" 2>&1
  end=$((SECONDS + QUEUE_SECONDS))
  while ((SECONDS < end)) && [[ "$applied" != "$events" ]]; do
    sleep 5
    applied=$(sql taskflow_worker 'SELECT coalesce(sum(last_sequence), 0) FROM owners')
  done
  sent=$(sql taskflow_api 'SELECT count(published_at), extract(epoch FROM min(published_at)),
    extract(epoch FROM max(published_at)) FROM outbox_events')
  last=$(sql taskflow_worker 'SELECT sum(last_sequence), extract(epoch FROM max(updated_at)) FROM owners')
  awk -v events="$events" -v sent="$sent" -v last="$last" 'BEGIN {
    split(sent, api, "|"); split(last, worker, "|")
    printf "queue: %d events waiting\n", events
    printf "queue: published %d in %.1f s (%.1f events/s)\n", api[1], api[3] - api[2], api[1] / (api[3] - api[2])
    printf "queue: applied by the worker %d in %.1f s (%.1f events/s)\n",
      worker[1], worker[2] - api[2], worker[1] / (worker[2] - api[2]) }'
  [[ "$applied" == "$events" ]] && return
  printf 'queue: the window ended first; the rest is skipped and the copies are rebuilt (ADR 0003)\n'
  skip_backlog
}

# Las copias que se van a usar, completas; y la de la cuenta grande, comparada tarea por tarea.
prepare_copies() {
  run_k6 warm.js || failures=$((failures + 1))
  OWNER=$(sql taskflow_api "SELECT id FROM users WHERE email = 'load-user-0@example.com'")
  expect_equal "ADR 0003 the copy of the big account is equal to its tasks" "10000 tasks, all equal" \
    "$(copies_match | head -n 1)"
}

# Cuántos eventos no llegaron todavía al worker: los que la API no envió y los que esperan en su cola. Si una de las dos
# no contesta, la prueba termina: tomar el silencio como un cero mediría con la cola atrasada.
events_behind() {
  local unsent queued
  unsent=$(sql taskflow_api 'SELECT count(*) FROM outbox_events WHERE published_at IS NULL')
  queued=$(docker compose exec -T rabbitmq rabbitmqctl --quiet --no-table-headers list_queues -p taskflow \
    name messages | awk '$1 == "worker.events" { print $2 }')
  if [[ ! "$unsent $queued" =~ ^[0-9]+\ [0-9]+$ ]]; then
    printf 'could not count the events behind: %s, %s\n' "$unsent" "$queued" >&2
    return 1
  fi
  printf '%s' $((unsent + queued))
}

# La copia completa se mide con la cola al día. Se dice cuánto quedó atrasada y cuánto tardó.
catch_up() {
  local behind start=$SECONDS
  behind=$(events_behind)
  printf 'queue: %s events behind when the load ended\n' "$behind"
  while ((behind > 0 && SECONDS - start < 600)); do
    sleep 5
    behind=$(events_behind)
  done
  printf 'queue: %s events behind after %s s more\n' "$behind" $((SECONDS - start))
}

# Lo mismo que hace tests/infrastructure/reports.sh: la copia queda como si le faltara un evento.
forget_copy() {
  sql taskflow_worker "DELETE FROM task_copies WHERE owner_id = '$OWNER';
    UPDATE owners SET is_copy_complete = FALSE WHERE id = '$OWNER'" > "$ANSWERS/forget.log"
  expect_equal "the copy of the big account is incomplete" "f" \
    "$(sql taskflow_worker "SELECT is_copy_complete FROM owners WHERE id = '$OWNER'")"
}

# De cada contenedor: la memoria máxima que llegó a ocupar, con su caché de disco, y cuánto lo frenó su límite de CPU.
resources() {
  local container
  for container in $(docker compose ps --quiet); do
    docker inspect --format '{{.Name}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}' "$container" | tr '\n' ' '
    # shellcheck disable=SC2016 # el programa de awk es para el contenedor
    docker exec "$container" awk '
      FILENAME ~ /peak/ { peak = $1; next }
      { value[$1] = $2 }
      END {
        throttled = value["nr_periods"] ? 100 * value["nr_throttled"] / value["nr_periods"] : 0
        printf "peak=%.0fMiB cpu_throttled=%.0f%%\n", peak / 1048576, throttled
      }' /sys/fs/cgroup/memory.peak /sys/fs/cgroup/cpu.stat
  done
  awk '$2 > max { max = $2 } END { printf "/k6 peak=%.0fMiB\n", max / 1048576 }' "$ANSWERS/k6-memory"
}

# Por si una corrida anterior quedó a medias.
remove_copy
docker compose up --build --detach --wait > "$ANSWERS/up.log" 2>&1 || { cat "$ANSWERS/up.log"; exit 1; }
printf 'Docker: %s\n' "$(docker info --format '{{.NCPU}} CPU, {{.MemTotal}} bytes of memory')"

# Cada cambio espera a que el disco confirme. De esto dependen el techo de la cola y las escrituras.
printf 'disk, one 8 kB commit (pg_test_fsync): '
docker compose exec -T postgres pg_test_fsync --secs-per-test 1 --filename /var/lib/postgresql/fsync.test |
  awk '$1 == "fdatasync" && !seen++ { print $2, $3 ",", $4, $5 }'

printf '\n== Data: 50 accounts, one with 10 000 tasks ==\n'
docker compose stop rabbitmq > "$ANSWERS/stop.log" 2>&1
# Cargar los datos no es una medida, y va sin esperar al disco en cada cambio. Se restaura antes de medir.
durability 'SET synchronous_commit = off'
run_k6 seed.js
durability 'RESET synchronous_commit'
expect_equal "every commit waits for the disk again" "on" "$(sql postgres 'SHOW synchronous_commit')"
measure_queue
prepare_copies

printf '\n== Load: 50 people and their reports ==\n'
# Una foto del consumo a mitad de la carga, de todos los contenedores del equipo.
(sleep 70 && docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} memory={{.MemUsage}}') \
  > "$ANSWERS/stats" 2>&1 &
run_k6 load.js || failures=$((failures + 1))
wait
catch_up

printf '\n== Reports with the system idle ==\n'
run_k6 warm.js || failures=$((failures + 1))

printf '\n== Six people asking for reports without a pause ==\n'
run_k6 report-ceiling.js || failures=$((failures + 1))

for round in 1 2 3; do
  printf '\n== Report with a full copy, round %s ==\n' "$round"
  forget_copy
  run_k6 full-copy.js || failures=$((failures + 1))
done

printf '\n== During the load ==\n'
grep taskflow "$ANSWERS/stats" || true
printf '\n== Memory and CPU of the copy ==\n'
resources

if ((failures > 0)); then
  printf '\n%s goals or checks failed\n' "$failures"
  exit 1
fi
printf '\nAll goals met\n'
