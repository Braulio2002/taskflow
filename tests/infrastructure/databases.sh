#!/bin/sh
# Consultas a las dos bases con el usuario de cada servicio. Se carga con "." dentro del contenedor de herramientas.
PGPASSFILE=$(mktemp)
export PGPASSFILE
trap 'rm -f "$PGPASSFILE"' EXIT

# query <usuario> <archivo de clave> <base> <sql>: imprime la respuesta o el error
query() {
  printf 'postgres:5432:*:%s:%s\n' "$1" "$(cat "/run/secrets/$2")" > "$PGPASSFILE"
  printf '%s\n' "$4" | psql --host postgres --username "$1" --dbname "$3" --no-password --no-psqlrc -At 2>&1 || true
}
as_api() { query taskflow_api postgres_api "$@"; }
as_worker() { query taskflow_worker postgres_worker "$@"; }
as_admin() { query postgres postgres_admin "$@"; }
