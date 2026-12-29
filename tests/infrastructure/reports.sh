#!/usr/bin/env bash
# Pide reportes como una persona, de punta a punta: la cola, el cálculo, los archivos y su descarga.
# Lo ejecuta tests/infrastructure/check.sh, y también se puede usar solo con el sistema en marcha.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
trap 'rm -rf "$ANSWERS"' EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

# request_report: pide uno, espera a que termine y lo deja como última respuesta. Imprime su identificador.
request_report() {
  local id
  as_person POST /reports '{"timeZone":"America/Lima"}' > /dev/null
  id=$(field id)
  for _ in $(seq 70); do
    as_person GET "/reports/$id" > /dev/null
    [[ "$(field status)" == in_progress ]] || break
    sleep 0.5
  done
  printf '%s' "$id"
}

# number <nombre>: el valor de un número del cuerpo de la última respuesta
number() { grep -oE "\"$1\":[0-9]+" "$ANSWERS/body" | head -n 1 | cut -d ':' -f 2; }

# forget_a_change: deja la copia del worker como si le faltara un evento, e imprime cuántas personas cambió
forget_a_change() {
  tar -cf - tests/infrastructure | docker compose run --rm --no-deps -T --workdir /tmp migrations -c "
    tar -xf - && . tests/infrastructure/databases.sh &&
    as_worker taskflow_worker \"
      DELETE FROM task_copies WHERE owner_id = '$OWNER';
      UPDATE owners SET is_copy_complete = FALSE WHERE id = '$OWNER'\"" 2> "$ANSWERS/forget.log" | tail -n 1 ||
    cat "$ANSWERS/forget.log"
}

expect_equal "FR-01 an account is created" "201" "$(sign_up 'Prueba de reportes')"
load_person
finished=$(create_task 'private-marker =1+1')
create_task 'private-marker Añadir índices' > /dev/null
as_person PUT "/tasks/$finished/status" '{"status":"in_progress"}' > /dev/null
as_person PUT "/tasks/$finished/status" '{"status":"completed"}' > /dev/null

report=$(request_report)
as_person GET "/reports/$report" > /dev/null
expect_equal "FR-14 the report is ready and counts every task" "ready 2 1 1" \
  "$(field status) $(number total) $(number pending) $(number completed)"
expect_equal "FR-17 the file is downloaded" "200 attachment; filename=\"reporte-$(TZ=UTC+5 date +%F).csv\"" \
  "$(as_person GET "/reports/$report/file?format=csv") $(header Content-Disposition)"
expect_equal "FR-17 the file is for Excel in Peru: accents, columns and one row for each task" \
  'efbbbf "Tarea";"Estado";"Creada";"Completada";"Tardó (minutos)" 3' \
  "$(head -c 3 "$ANSWERS/body" | od -An -tx1 | tr -d ' ') $(head -n 1 "$ANSWERS/body" | tail -c +4 | tr -d '\r') $(grep -c '' "$ANSWERS/body")"

create_task 'private-marker después' > /dev/null
as_person GET "/reports/$report" > /dev/null
expect_equal "FR-16 it says how many tasks changed afterwards" "1" "$(number changedTasks)"

expect_equal "the copy of the worker loses a change" "UPDATE 1" "$(forget_a_change)"
report=$(request_report)
as_person GET "/reports/$report" > /dev/null
expect_equal "BR-06 a copy that lost a change repairs itself before calculating" "ready 3" "$(field status) $(number total)"
expect_equal "FR-12 and it ends up equal to the tasks of the API" "3 tasks, all equal" "$(copies_match)"

sign_up 'Otra persona' > /dev/null
load_person
expect_equal "FR-11 nobody else sees the report or its file" "404 404" \
  "$(as_person GET "/reports/$report") $(as_person GET "/reports/$report/file?format=csv")"

expect_equal "NFR-08 the files belong to the worker, and the API can only read them" "10001:2000 640" \
  "$(docker compose exec -T worker stat -c '%u:%g %a' "/reports/$report.csv")"
expect_error "NFR-08 the API cannot write in the folder of the reports" "Read-only file system" \
  "$(docker compose exec -T api touch /reports/intruder 2>&1 || true)"
exit "$failures"
