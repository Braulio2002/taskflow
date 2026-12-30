#!/usr/bin/env bash
# Apaga, mata y borra partes del sistema con trabajo pendiente, y comprueba que al volver no se perdió ningún cambio.
# Corre en su propia copia, que levanta en otro puerto y borra al terminar: el sistema en marcha no se toca.
# Usa las imágenes que ya existen. Si cambió el código, antes: docker compose build
# Uso: bash tests/infrastructure/outages.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
# Esta variable gana sobre el "name:" del Compose, así que también vale para los archivos de apoyo.
export COMPOSE_PROJECT_NAME=taskflow-outages TASKFLOW_PORT=8092 COMPOSE_PROGRESS=quiet
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
# shellcheck disable=SC2329 # la llama «trap»
remove_copy() {
  local status=$?
  # Sus registros se van con ella. Si algo salió mal, esta es la última vez que se pueden leer.
  if ((status != 0)); then docker compose logs --no-color --tail 40 api worker rabbitmq >&2 || true; fi
  # shellcheck disable=SC2046 # son varios procesos: las personas que sigan trabajando
  kill $(jobs -p) 2> /dev/null || true
  # Lo que está en pausa no se entera de que le piden parar.
  docker compose unpause api > /dev/null 2>&1 || true
  docker compose unpause worker > /dev/null 2>&1 || true
  # El nombre va escrito, y no solo en la variable, porque esto borra los datos.
  docker compose --project-name taskflow-outages down --volumes ||
    printf 'Something is left. Remove it with: docker compose -p taskflow-outages down --volumes\n' >&2
  rm -rf "$ANSWERS"
}
trap remove_copy EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/containers.sh
. tests/infrastructure/containers.sh

# Primero se borra lo que haya dejado una vez anterior que se cortó.
docker compose --project-name taskflow-outages down --volumes
docker compose up --detach --wait rabbitmq worker web
# Pregunta en qué puerto quedó la web, así que va después de levantarla.
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

ALL_ARRIVED='tasks that differ: 0, incomplete copies: 0, events to send: 0'
NO_DEAD_LETTERS='"queue":"worker.events.dead","count":0
"queue":"api.results.dead","count":0'

# being <persona> <orden> [argumentos]: la ejecuta con su cuenta. Cada una tiene su carpeta: pueden trabajar a la vez.
being() {
  local ANSWERS="$ANSWERS/$1" TOKEN="" OWNER=""
  shift
  load_person
  "$@"
}

# join <persona>: le crea una cuenta con una tarea, y espera a que el worker la tenga. Imprime la situación.
join() {
  mkdir -p "$ANSWERS/$1"
  touch "$ANSWERS/$1/token" "$ANSWERS/$1/owner"
  being "$1" sign_up "$1" > /dev/null
  being "$1" create_task 'La primera' > /dev/null
  inside settle
}

# note <método> <ruta> [json]: hace la petición e imprime su código en una línea. La repite si nadie contestó (000):
# con el equipo cargado, Docker Desktop a veces acepta una conexión a localhost y no la lleva a ninguna parte.
note() {
  local code
  for _ in 1 2 3; do
    code=$(as_person "$@")
    if [[ "$code" != 000 ]]; then break; fi
  done
  printf '%s\n' "$code"
}

# work <persona>: seis cambios en dos tareas. Una se crea, avanza, se completa y se edita; la otra se crea y se borra.
work() {
  local ANSWERS="$ANSWERS/$1" TOKEN="" OWNER="" kept removed
  load_person
  note POST /tasks '{"title":"Preparar la demostración"}'
  kept=$(field id || true)
  note PUT "/tasks/$kept/status" '{"status":"in_progress"}'
  note PUT "/tasks/$kept/status" '{"status":"completed"}'
  note PATCH "/tasks/$kept" '{"version":3,"title":"Mostrar la demostración"}'
  note POST /tasks '{"title":"Se borra"}'
  removed=$(field id || true)
  note DELETE "/tasks/$removed"
}

# work_until <persona> <segundo>: con pausas. Sin ellas, Nginx frenaría a las tres personas, que comparten dirección.
work_until() {
  while ((SECONDS < $2)); do
    work "$1"
    sleep 1
  done
}

# inside <orden> [sql]: lo que contesta outages-inside.sh, o su error
inside() {
  in_tools "exec sh tests/infrastructure/outages-inside.sh $1 \"${2:-}\"" 2> "$ANSWERS/inside.log" ||
    cat "$ANSWERS/inside.log"
}

# eventually <respuesta> <orden> [argumentos]: repite la orden hasta que conteste eso, 30 segundos como máximo
eventually() {
  local expected=$1 deadline=$((SECONDS + 30)) answer
  shift
  answer=$("$@")
  while [[ "$answer" != "$expected" ]] && ((SECONDS < deadline)); do
    sleep 0.5
    answer=$("$@")
  done
  printf '%s' "$answer"
}

# queues: los mensajes de cada cola que esperan y los que alguien tiene en la mano. RabbitMQ los cuenta cada 5 segundos.
# shellcheck disable=SC2329 # la llama «eventually»
queues() {
  docker compose exec -T rabbitmq rabbitmqctl --quiet list_queues --vhost taskflow --no-table-headers \
    name messages_ready messages_unacknowledged | tr '\t' ' ' | grep -v dead | sort | xargs
}

# hold_worker <sql>: bloquea algo que el worker va a necesitar, para poder cortarlo justo ahí
hold_worker() {
  : > "$ANSWERS/hold"
  inside hold "$1" > "$ANSWERS/hold" &
  eventually 'NOTICE:  held' tail -n 1 "$ANSWERS/hold" > /dev/null
}
worker_waits() { eventually 'NOTICE:  the worker waits' tail -n 1 "$ANSWERS/hold"; }
# Lo bloqueado se suelta al terminar el contenedor que lo bloqueó, el único que no es de un servicio.
release_worker() {
  docker ps --quiet --filter label=com.docker.compose.project=taskflow-outages \
    --filter label=com.docker.compose.oneoff=True | xargs docker kill > /dev/null
}

# figures <persona>: las cifras de su última respuesta. Las del reporte y las del resumen vienen con el mismo formato.
figures() {
  grep -oE '"total":[0-9]+(,"(pending|inProgress|completed|averageResolutionSeconds)":([0-9]+|null)){4}' \
    "$ANSWERS/$1/body" || printf 'no figures'
}

# expect_right_report <descripción> <persona> <reporte>: sale, y con las mismas cifras que la API saca de las tareas
expect_right_report() {
  local reported
  being "$2" wait_for_report "$3"
  reported="$(being "$2" field status || true) $(figures "$2")"
  being "$2" as_person GET /tasks/summary > /dev/null
  expect_equal "$1" "ready $(figures "$2")" "$reported"
}

expect_nothing_lost() {
  expect_equal "FR-12 $1, the worker has every change and the same tasks as the API" "$ALL_ARRIVED" "$(inside settle)"
  expect_equal "FR-12 $1, there are no dead letters" "$NO_DEAD_LETTERS" "$(dead_letters)"
}

# 1. RabbitMQ se apaga un minuto mientras tres personas trabajan.
for person in ana luis rosa; do join "$person" > /dev/null; done
docker compose stop rabbitmq
back_at=$((SECONDS + 60))
working=()
for person in ana luis rosa; do
  work_until "$person" "$back_at" > "$ANSWERS/$person/codes" &
  working+=("$!")
done
# De uno en uno: «wait» con varios solo dice cómo terminó el último.
for job in "${working[@]}"; do wait "$job"; done
changes=$(cat "$ANSWERS"/*/codes | grep -c '^20')
expect_equal "FR-12 without RabbitMQ, every change of three people is accepted" "200 201 204" \
  "$(sort -u "$ANSWERS"/*/codes | xargs)"
inside catch-up > "$ANSWERS/catch-up" &
measuring=$!
docker compose start rabbitmq
wait "$measuring"
{ read -r behind && read -r caught_up && read -r seconds; } < "$ANSWERS/catch-up"
printf '      RabbitMQ was away for 60 seconds and %s changes. When it came back: %s\n' "$changes" "$behind"
expect_equal "NFR-04 the difference is 0 in $seconds seconds, and the limit is 30" "$ALL_ARRIVED, in time" \
  "$caught_up, $(if ((seconds <= 30)); then echo in time; else echo late; fi)"
expect_equal "FR-12 after the outage of RabbitMQ, there are no dead letters" "$NO_DEAD_LETTERS" "$(dead_letters)"

# 2. El worker muere con un reporte a medias: se le bloquea la tabla que lee para calcularlo, y ahí se le mata.
hold_worker 'LOCK TABLE task_copies IN ACCESS EXCLUSIVE MODE'
being ana as_person POST /reports '{"timeZone":"America/Lima"}' > /dev/null
report=$(being ana field id || true)
worker_waits > /dev/null
docker compose kill worker
being ana as_person GET "/reports/$report" > /dev/null
expect_equal "the worker is killed in the middle of a report" "exited 137, in_progress" \
  "$(wait_for worker '{{.State.Status}} {{.State.ExitCode}}' '^exited'), $(being ana field status || true)"
release_worker
docker compose start worker
expect_right_report "FR-14 when it is back, that report comes out with the figures of the tasks" ana "$report"
expect_nothing_lost "after killing the worker"

# 3. PostgreSQL se apaga con un mensaje en la mano de la API y tres en la del worker. En la cola van primero el reporte
# de Ana y después las tareas de Luis. La API está en pausa cuando le llega la respuesta de Ana, y el worker se queda en
# las tareas de Luis, porque su fila está bloqueada. A este reporte se le dan dos minutos más: apagar y encender
# contenedores puede tardar más de los 30 segundos que vive, y que venza a tiempo se comprueba en el caso 4.
work ana > /dev/null
hold_worker "SELECT FROM owners WHERE id = '$(cat "$ANSWERS/luis/owner")' FOR UPDATE"
docker compose pause worker
being ana as_person POST /reports '{"timeZone":"America/Lima"}' > /dev/null
report=$(being ana field id || true)
inside more-time "$report" > /dev/null
for title in Una Dos Tres; do being luis create_task "$title" > /dev/null; done
eventually 'api.results 0 0 worker.events 0 4' queues > /dev/null
docker compose pause api
docker compose unpause worker
worker_waits > /dev/null
docker compose stop postgres
docker compose unpause api
expect_equal "without PostgreSQL, the API gives its message back and the worker keeps the three in its hand" \
  "api.results 1 0 worker.events 0 3" "$(eventually 'api.results 1 0 worker.events 0 3' queues)"
docker compose start postgres
expect_right_report "FR-14 when PostgreSQL is back, the report comes out with the figures of the tasks" ana "$report"
expect_nothing_lost "after the outage of PostgreSQL"

# 4. Sin el worker, un reporte vence. Mientras tanto se juntan cambios en la cola y, sin RabbitMQ, también en la tabla
# de salida. Con los dos llenos se apaga todo.
docker compose stop worker
asked_at=$SECONDS
report=$(being rosa request_report)
# Se redondea a 5 segundos hacia abajo, por lo que tarda cada pregunta.
expect_equal "FR-15 without the worker, a report fails after 30 seconds" "failed REPORT_TIMED_OUT 30" \
  "$(being rosa field status || true) $(being rosa field failureCode || true) $(((SECONDS - asked_at) / 5 * 5))"
expect_equal "FR-15 and another one can be requested" "202 in_progress" \
  "$(being rosa as_person POST /reports '{"timeZone":"America/Lima"}') $(being rosa field status || true)"
expect_equal "FR-15 and it is not the one that failed" "yes" \
  "$(if [[ "$(being rosa field id || true)" != "$report" ]]; then echo yes; else echo no; fi)"
work rosa > /dev/null
in_the_queue=$(eventually 'api.results 0 0 worker.events 8 0' queues)
docker compose stop rabbitmq
work rosa > /dev/null
expect_equal "there are changes in the queue and in the outbox when everything stops" \
  "api.results 0 0 worker.events 8 0, tasks that differ: 2, incomplete copies: 0, events to send: 6" \
  "$in_the_queue, $(inside situation)"
docker compose down
docker compose up --detach --wait rabbitmq worker web
expect_nothing_lost "after stopping everything"

# 5. Se borra el volumen de RabbitMQ con cambios sin entregar. El worker no se entera hasta el siguiente reporte.
docker compose stop worker
work rosa > /dev/null
eventually 'api.results 0 0 worker.events 6 0' queues > /dev/null
docker compose rm --stop --force rabbitmq
docker volume rm taskflow-outages_rabbitmq_data > /dev/null
docker compose up --detach --wait rabbitmq
docker compose start worker
expect_equal "the changes that were in the volume of RabbitMQ are lost" \
  "tasks that differ: 1, incomplete copies: 0, events to send: 0" "$(inside situation)"
report=$(being rosa request_report)
expect_right_report "FR-14 the next report asks for a copy, and comes out with the figures of the tasks" rosa "$report"
expect_nothing_lost "after losing the volume of RabbitMQ"
exit "$failures"
