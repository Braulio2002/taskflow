#!/usr/bin/env bash
# Comprueba las claves, los permisos, las colas y los límites de RabbitMQ.
# Lo ejecuta tests/infrastructure/check.sh; necesita el sistema en marcha.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

# Si una consulta falla, su error queda como respuesta y la comparación lo muestra.
rabbitmq() { docker compose exec -T rabbitmq rabbitmqctl --quiet "$@" 2>&1 || true; }

# enters_with <usuario> <servicio>: ¿RabbitMQ acepta la clave que recibió ese servicio?
# La clave va de un contenedor al otro por la entrada estándar y nunca se imprime.
enters_with() {
  if docker compose run --rm --no-deps -T --entrypoint cat secrets "/secrets/$2/rabbitmq_password" 2> /dev/null |
    docker compose exec -T rabbitmq rabbitmqctl authenticate_user "$1" > /dev/null 2>&1; then
    echo yes
  else
    echo no
  fi
}

expect_equal "NFR-08 the API secret opens RabbitMQ" "yes" "$(enters_with taskflow_api api)"
expect_equal "NFR-08 the worker secret opens RabbitMQ" "yes" "$(enters_with taskflow_worker worker)"
expect_equal "NFR-08 the operator secret opens RabbitMQ" "yes" "$(enters_with taskflow_operator operator)"
expect_equal "NFR-08 the worker secret does not open the API account" "no" "$(enters_with taskflow_api worker)"

expect_equal "NFR-08 RabbitMQ has three users and no guest" "taskflow_api taskflow_operator taskflow_worker" \
  "$(rabbitmq list_users --no-table-headers | cut -f 1 | sort | xargs)"
# Después del usuario va qué puede configurar, escribir y leer.
expect_equal "NFR-08 each service only writes and reads what is its own" \
  'taskflow_api ^$ ^(taskflow\.events|(worker\.events|api\.results)\.dead)$ ^api\.results$
taskflow_operator ^$ ^$ ^(worker\.events|api\.results)\.dead$
taskflow_worker ^$ ^taskflow\.results$ ^worker\.events$' \
  "$(rabbitmq list_permissions --vhost taskflow --no-table-headers | tr '\t' ' ' | sort)"
expect_equal "NFR-08 only the port that asks for a user is open to the network" ":::5672" \
  "$(docker compose exec -T rabbitmq netstat -ltn | awk '/LISTEN/ && $4 !~ /^(127\.|::1:)/ { print $4 }')"

expect_equal "every message has a queue and every rejected message a dead letter queue" \
  'taskflow.dead api.results.dead api.results
taskflow.dead worker.events.dead worker.events
taskflow.events worker.events #
taskflow.results api.results #' \
  "$(rabbitmq list_bindings --vhost taskflow --no-table-headers source_name destination_name routing_key |
    tr '\t' ' ' | grep '^taskflow' | sort)"

# limits_of <cola>: rechaza al llenarse y aparta el mensaje que falla tres veces
limits_of() {
  printf '[{dead-letter-exchange,taskflow.dead},{dead-letter-routing-key,%s},{dead-letter-strategy,at-least-once},' "$1"
  printf '{delivery-limit,2},{max-length-bytes,67108864},{overflow,reject-publish}]'
}
DEAD_LIMITS='[{delivery-limit,-1},{max-length-bytes,67108864},{message-ttl,604800000}]'
expect_equal "the queues have the expected type, single active consumer and limits" \
  "api.results quorum [{x-queue-type,quorum}] $(limits_of api.results)
api.results.dead quorum [{x-queue-type,quorum}] $DEAD_LIMITS
worker.events quorum [{x-queue-type,quorum},{x-single-active-consumer,true}] $(limits_of worker.events)
worker.events.dead quorum [{x-queue-type,quorum}] $DEAD_LIMITS" \
  "$(rabbitmq list_queues --vhost taskflow --no-table-headers name type arguments effective_policy_definition |
    tr -d '<>" ' | tr '\t' ' ' | sort)"

expect_equal "RabbitMQ stops accepting messages at 300 MB" "300000000" \
  "$(rabbitmq eval 'vm_memory_monitor:get_memory_limit().')"
expect_equal "its container has 512 MB" "536870912" \
  "$(docker inspect --format '{{.HostConfig.Memory}}' "$(docker compose ps --quiet rabbitmq)")"
expect_equal "the internal log of the queues stops at 64 MB" "64000000" \
  "$(rabbitmq eval 'maps:get(wal_max_size_bytes, ra_system:fetch(quorum_queues)).')"

exit "$failures"
