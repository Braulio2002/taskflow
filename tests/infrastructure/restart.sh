#!/usr/bin/env bash
# Apaga la API, después PostgreSQL y al final todo. Comprueba qué responde mientras tanto y que los datos siguen ahí.
# Uso, con el sistema en marcha: bash tests/infrastructure/restart.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
# Si se interrumpe a la mitad, la base no puede quedar en pausa: después «up» no sabría levantarla.
trap 'docker compose unpause postgres > /dev/null 2>&1 || true; rm -rf "$ANSWERS"' EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh

MARKER="restart-test-$$"
SESSION=/api/v1/sessions/current/tokens

# renew: lo que responde la API al renovar la sesión. Con cada renovación, la cookie cambia.
renew() {
  local code cookie
  code=$(send "$SESSION" '{}' --header "Cookie: $(cat "$ANSWERS/cookie")")
  cookie=$(header Set-Cookie | cut -d ';' -f 1)
  if [[ "$code" == 200 ]]; then printf '%s' "$cookie" > "$ANSWERS/cookie"; fi
  printf '%s %s' "$code" "$(field code)"
}

# renew_within <segundos>: insiste hasta que la sesión se renueva, e imprime la última respuesta
renew_within() {
  local answer=""
  for _ in $(seq "$1"); do
    answer=$(renew)
    [[ "$answer" == "200 " ]] && break
    sleep 1
  done
  printf '%s' "$answer"
}

credential="$(random_id)"
expect_equal "FR-01 an account is created" "201" "$(send /api/v1/users \
  "{\"name\":\"Prueba de reinicio\",\"email\":\"restart-$(random_id)@example.com\",\"password\":\"$credential\"}")"
header Set-Cookie | cut -d ';' -f 1 > "$ANSWERS/cookie"

# Con la base en pausa, la petición queda a la mitad dentro de la API, y en ese momento se le pide que se apague.
docker compose pause postgres
stopped_before=$(docker compose logs --no-log-prefix api | grep -c '"stopping"' || true)
renew > "$ANSWERS/in-progress" &
in_progress=$!
sleep 1
docker compose stop api &
stopping=$!
for _ in $(seq 50); do
  stopped=$(docker compose logs --no-log-prefix api | grep -c '"stopping"' || true)
  ((stopped > stopped_before)) && break
  sleep 0.1
done
docker compose unpause postgres
wait "$in_progress" "$stopping"
expect_equal "FR-04 a request in progress gets its answer before the API stops" "200 " "$(cat "$ANSWERS/in-progress")"
# shellcheck disable=SC2046 # puede haber varias copias, y cada una es un argumento
expect_equal "the API finishes its work before it stops" "0" \
  "$(docker inspect --format '{{.State.ExitCode}}' $(docker compose ps --all --quiet api) | sort -u)"
expect_equal "FR-18 without the API, the web still opens" "200" "$(ask /sign-in)"
expect_equal "FR-18 without the API, the answer says so" "503 SERVICE_UNAVAILABLE" "$(renew)"
expect_equal "FR-18 the answer says when to try again" "5" "$(header Retry-After)"
# Docker da por enferma a la base que estuvo en pausa hasta que la vuelve a revisar, y no levantaría la API.
for _ in $(seq 30); do
  [[ "$(docker inspect --format '{{.State.Health.Status}}' taskflow-postgres)" == healthy ]] && break
  sleep 1
done
docker compose start api
expect_equal "FR-04 the session goes on when the API is back" "200 " "$(renew_within 30)"

docker compose stop postgres
expect_equal "FR-18 without its database, the API says so" "503 SERVICE_UNAVAILABLE" "$(renew)"
expect_equal "FR-04 a failure does not take the session away" "" "$(header Set-Cookie)"
docker compose start postgres
expect_equal "FR-04 the session goes on when the database is back" "200 " "$(renew_within 30)"

# PostgreSQL crea este número una sola vez, junto con sus datos.
database_identity() {
  docker compose exec -T postgres sh -c 'pg_controldata "$PGDATA"' | sed -n 's/^Database system identifier: *//p'
}

before=$(database_identity)
docker compose exec -T rabbitmq rabbitmqctl --quiet set_global_parameter restart_test "\"$MARKER\""

docker compose down
docker compose up --detach --wait postgres rabbitmq

expect_equal "PostgreSQL keeps its data" "${before:-an identifier}" "$(database_identity)"
expect_equal "RabbitMQ keeps its data" "restart_test \"$MARKER\"" \
  "$(docker compose exec -T rabbitmq rabbitmqctl --quiet list_global_parameters --no-table-headers |
    tr '\t' ' ' | grep '^restart_test' || true)"
docker compose exec -T rabbitmq rabbitmqctl --quiet clear_global_parameter restart_test

# También levanta lo que "--wait" dejó fuera: las migraciones son una tarea que termina.
docker compose up --detach
expect_equal "FR-04 restarting everything does not close the session" "200 " "$(renew_within 60)"
exit "$failures"
