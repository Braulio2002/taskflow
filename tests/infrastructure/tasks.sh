#!/usr/bin/env bash
# Usa las tareas como una persona y comprueba que el worker se entera de cada cambio.
# Lo ejecuta tests/infrastructure/check.sh, y también se puede usar solo con el sistema en marcha.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
trap 'rm -rf "$ANSWERS"' EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/containers.sh
. tests/infrastructure/containers.sh
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

expect_equal "FR-01 an account is created" "201" "$(sign_up 'Prueba de tareas')"
load_person
finished=$(create_task 'private-marker terminada')
create_task 'private-marker pendiente' > /dev/null
removed=$(create_task 'private-marker borrada')
expect_equal "FR-08 a task starts" "200" "$(as_person PUT "/tasks/$finished/status" '{"status":"in_progress"}')"
expect_equal "FR-08 a task is completed" "200" "$(as_person PUT "/tasks/$finished/status" '{"status":"completed"}')"
expect_equal "FR-10 a task is deleted" "204" "$(as_person DELETE "/tasks/$removed")"
expect_equal "FR-12 the worker has the same tasks as the API" "2 tasks, all equal" "$(copies_match)"

# Sin la hora ni el nivel: solo de qué cola habla y cuántos mensajes tiene.
expect_equal "there are no dead letters, and the operator can see it" \
  '"queue":"worker.events.dead","count":0
"queue":"api.results.dead","count":0' \
  "$(docker compose run --rm --no-deps -T dead-letters 2> "$ANSWERS/dead-letters.log" |
    tr -d ' ' | grep -oE '"queue":"[^"]*","count":[0-9]+' || cat "$ANSWERS/dead-letters.log")"
exit "$failures"
