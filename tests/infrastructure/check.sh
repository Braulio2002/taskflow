#!/usr/bin/env bash
# Comprueba la base del sistema en marcha: arranque, claves, permisos, colas y registros.
# Uso: docker compose up --build -d && bash tests/infrastructure/check.sh
set -euo pipefail
# Git Bash en Windows no debe traducir las rutas que son de los contenedores.
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

ANSWERS=$(mktemp -d)
trap 'rm -rf "$ANSWERS"' EXIT

# wait_for <contenedor> <dato> <patrón>: imprime el dato cuando cumple el patrón, o el último a los 2 minutos
wait_for() {
  local value=""
  for _ in $(seq 120); do
    value=$(docker inspect --format "$2" "$1")
    [[ "$value" =~ $3 ]] && break
    sleep 1
  done
  printf '%s' "$value"
}

OUTCOME='{{.State.Status}} {{.State.ExitCode}}'
expect_equal "FR-19 the secrets are created" "exited 0" "$(wait_for taskflow-secrets "$OUTCOME" '^exited')"
expect_equal "FR-19 the migrations finish" "exited 0" "$(wait_for taskflow-migrations "$OUTCOME" '^exited')"
expect_equal "FR-19 RabbitMQ is ready" "healthy" \
  "$(wait_for taskflow-rabbitmq '{{.State.Health.Status}}' '^healthy$')"

# Los tres grupos son independientes, así que van a la vez.
bash tests/infrastructure/rabbitmq.sh > "$ANSWERS/rabbitmq" 2>&1 &
rabbitmq=$!
# El script entra como un archivo comprimido y no montando la carpeta: así no importan los permisos del clon.
tar -cf - tests/infrastructure | docker compose run --rm --no-deps -T --workdir /tmp migrations -c '
  tar -xf - && exec sh tests/infrastructure/inside-network.sh' > "$ANSWERS/network" 2> "$ANSWERS/network.log" &
network=$!
# De las claves se listan el nombre, el dueño y los permisos, nunca el contenido.
docker compose run --rm --no-deps -T --entrypoint sh secrets -c '
  cd /secrets
  stat -c "%n %u:%g %a" postgres/* rabbitmq/* api/* worker/* tools/*
  echo "reports $(stat -c "%u:%g %a" /reports)"
  for file in originals/*; do echo "$file $(wc -c < "$file")"; done
  while read -r original copy; do
    cmp -s "originals/$original" "$copy" || echo "$copy is not a copy of $original"
  done <<PAIRS
postgres_api api/postgres_password
postgres_worker worker/postgres_password
rabbitmq_api api/rabbitmq_password
rabbitmq_worker worker/rabbitmq_password
jwt_signing_key api/jwt_signing_key
PAIRS' > "$ANSWERS/secrets" 2> "$ANSWERS/secrets.log" || true

expect_equal "NFR-08 each service gets only its secrets, and only its user reads them" \
  "postgres/postgres_admin 70:70 400
rabbitmq/definitions.json 100:101 400
api/jwt_signing_key 1000:1000 400
api/postgres_password 1000:1000 400
api/rabbitmq_password 1000:1000 400
worker/postgres_password 10001:10001 400
worker/rabbitmq_password 10001:10001 400
tools/postgres_admin 10002:10002 400
tools/postgres_api 10002:10002 400
tools/postgres_migrations 10002:10002 400
tools/postgres_worker 10002:10002 400
reports 10001:2000 2750
originals/jwt_signing_key 64
originals/postgres_admin 64
originals/postgres_api 64
originals/postgres_migrations 64
originals/postgres_worker 64
originals/rabbitmq_api 64
originals/rabbitmq_worker 64" "$(cat "$ANSWERS/secrets")"

# Cada script termina con la cantidad de comprobaciones que fallaron.
wait "$rabbitmq" || failures=$((failures + $?))
wait "$network" || failures=$((failures + $?))
cat "$ANSWERS/rabbitmq" "$ANSWERS/network"

# Los registros se leen al final: ya incluyen los errores que provoca inside-network.sh.
docker compose logs --no-color postgres > "$ANSWERS/logs" 2>&1
logged() { if grep -q "$1" "$ANSWERS/logs"; then echo yes; else echo no; fi; }
expect_equal "the provoked errors are in the PostgreSQL log" "yes" "$(logged 'users_email_key')"
expect_equal "the provoked slow query is in the PostgreSQL log" "yes" "$(logged 'duration: .*pg_sleep')"
expect_equal "the PostgreSQL log has no emails, titles or hashes" "no" "$(logged 'private-marker')"

if ((failures > 0)); then
  cat "$ANSWERS/secrets.log" "$ANSWERS/network.log"
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
