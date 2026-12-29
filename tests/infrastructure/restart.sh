#!/usr/bin/env bash
# Apaga el sistema, lo vuelve a levantar y comprueba que los datos siguen ahí.
# Uso, con el sistema en marcha: bash tests/infrastructure/restart.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

MARKER="restart-test-$$"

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
exit "$failures"
