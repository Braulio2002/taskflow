#!/usr/bin/env bash
# Comprueba que la topología entra igual en el RabbitMQ que ofrece Amazon MQ (4.3), por su API de administración y con
# el mismo programa que usa la tarea de ECS (ADR 0014). Levanta un broker que se borra solo y no necesita el sistema.
# Uso: bash tests/infrastructure/amazon-mq.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

RABBITMQ=rabbitmq:4.3.9-management-alpine@sha256:3674bd227fb0f710a1b3808eabd57d29d0f36afcb592781b9cbcfdee9871c204
# La misma imagen de Python con la que corre el worker, que es la que usa la tarea.
PYTHON=$(sed -n 's/^FROM \(python:[^ ]*\) AS build$/\1/p' worker/Dockerfile)
broker="taskflow-amazon-mq-test-$$"
trap 'docker rm --force --volumes "$broker" > /dev/null' EXIT

# Claves de un solo uso. Van por variables de entorno, nunca en la línea de comandos.
for name in RABBITMQ_DEFAULT_PASS API_PASSWORD WORKER_PASSWORD OPERATOR_PASSWORD; do
  export "$name=$(openssl rand -hex 24)"
done
export ADMIN_USER=taskflow_admin RABBITMQ_DEFAULT_USER=taskflow_admin
export ADMIN_PASSWORD=$RABBITMQ_DEFAULT_PASS
export BROKER_URL=http://127.0.0.1:15672
DEFINITIONS=$(cat infrastructure/rabbitmq/definitions.template.json)
export DEFINITIONS

docker run --detach --rm --name "$broker" --memory 512m --tmpfs /var/lib/rabbitmq \
  --env RABBITMQ_DEFAULT_USER --env RABBITMQ_DEFAULT_PASS "$RABBITMQ" > /dev/null

waited=0
as_rabbitmq=(docker exec --interactive --user rabbitmq "$broker")
# Como el usuario del broker: si root crea antes la cookie de Erlang, el servidor no la puede leer y no arranca.
until "${as_rabbitmq[@]}" rabbitmq-diagnostics --quiet check_port_listener 15672 > /dev/null 2>&1; do
  if ((waited >= 120)); then
    printf 'RabbitMQ did not start in %s seconds\n' "$waited"
    docker logs "$broker" 2>&1 | tail -n 20
    exit 1
  fi
  sleep 2
  waited=$((waited + 2))
done

# run_python <programa>: dentro de la red del broker, sin publicar ningún puerto. Con --quiet, la descarga de la imagen
# no se mezcla con lo que responde el programa.
run_python() {
  docker run --quiet --rm --network "container:$broker" --env BROKER_URL --env DEFINITIONS --env ADMIN_USER \
    --env ADMIN_PASSWORD --env API_PASSWORD --env WORKER_PASSWORD --env OPERATOR_PASSWORD "$PYTHON" python -c "$1" 2>&1
}

rabbitmq() { "${as_rabbitmq[@]}" rabbitmqctl --quiet "$@" 2>&1; }

expect_equal "the broker runs the version line that Amazon MQ offers" "4.3.9" "$(rabbitmq version)"

loaded=$(run_python "$(cat infrastructure/aws/load_topology.py)") || failures=$((failures + 1))
expect_equal "the topology loads through the management API" \
  '{"level":"INFO","service":"topology","message":"topology loaded"}' "$loaded"

# Compara, sección por sección, lo que quedó en el broker con la plantilla. No cuentan los campos que agrega el
# broker, ni lo que ya traía: su administrador y los exchanges «amq.». Los exchanges se piden aparte porque la
# exportación deja fuera los internos, y «taskflow.dead» lo es.
COMPARE='
import base64, json, os, sys, urllib.request

credentials = base64.b64encode((os.environ["ADMIN_USER"] + ":" + os.environ["ADMIN_PASSWORD"]).encode()).decode()

def ask(path):
    request = urllib.request.Request(os.environ["BROKER_URL"] + path, headers={"Authorization": "Basic " + credentials})
    with urllib.request.urlopen(request, timeout=30) as answer:
        return json.load(answer)

def pick(items, keys):
    return sorted(json.dumps({key: item.get(key) for key in keys}, sort_keys=True) for item in items)

wanted = json.loads(os.environ["DEFINITIONS"])
loaded = ask("/api/definitions")
loaded["permissions"] = [item for item in loaded["permissions"] if item["user"] != os.environ["ADMIN_USER"]]
loaded["exchanges"] = [item for item in ask("/api/exchanges") if item["name"] and not item["name"].startswith("amq.")]

for section in ("permissions", "policies", "exchanges", "queues", "bindings"):
    keys = wanted[section][0].keys()
    found = pick(loaded[section], keys)
    sys.stdout.write(section + " " + ("same" if found == pick(wanted[section], keys) else str(found)) + "\n")
'
expect_equal "the permissions, policies, exchanges, queues and bindings are the ones of the template" \
  'permissions same
policies same
exchanges same
queues same
bindings same' "$(run_python "$COMPARE")"

expect_equal "each queue gets its policy" \
  'api.results api-results
api.results.dead dead-letters
worker.events worker-events
worker.events.dead dead-letters' \
  "$(rabbitmq list_queues --vhost taskflow --no-table-headers name policy | tr '\t' ' ' | sort)"

# enters_with <usuario> <clave>: ¿el hash que calculó la carga deja entrar con esa clave?
enters_with() {
  if printf '%s' "$2" | "${as_rabbitmq[@]}" rabbitmqctl authenticate_user "$1" > /dev/null 2>&1; then
    echo yes
  else
    echo no
  fi
}
expect_equal "the API user enters with its password" "yes" "$(enters_with taskflow_api "$API_PASSWORD")"
expect_equal "the worker user enters with its password" "yes" "$(enters_with taskflow_worker "$WORKER_PASSWORD")"
expect_equal "the operator user enters with its password" "yes" "$(enters_with taskflow_operator "$OPERATOR_PASSWORD")"
expect_equal "the API user does not enter with another password" "no" "$(enters_with taskflow_api "$WORKER_PASSWORD")"

if ((failures > 0)); then
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
