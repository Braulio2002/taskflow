#!/usr/bin/env bash
# Aplica las migraciones, las revierte y las vuelve a aplicar en un PostgreSQL que se borra al terminar.
# Comprueba que el esquema queda igual y que cada CHECK, UNIQUE y clave foránea rechaza lo que debe.
# Uso: bash tests/infrastructure/migrations.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
SERVER=taskflow-migrations-test-$$

docker compose build --quiet secrets postgres
# Sin clave porque no publica ningún puerto y vive unos segundos, con los datos en memoria.
docker run --rm --detach --name "$SERVER" --network none --tmpfs /var/lib/postgresql \
  --env POSTGRES_HOST_AUTH_METHOD=trust taskflow-postgres > /dev/null
trap 'docker stop --time 0 "$SERVER" > /dev/null' EXIT

# Los archivos entran como un archivo comprimido y no montando la carpeta: así no importan los permisos del clon.
tar -cf - database tests/infrastructure |
  docker run --rm --interactive --network "container:$SERVER" --tmpfs /tmp --workdir /tmp taskflow-tools -c '
    tar -xf - && exec sh tests/infrastructure/migrations-inside.sh'
