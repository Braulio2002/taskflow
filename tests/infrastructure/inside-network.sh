#!/bin/sh
# Comprueba, desde un contenedor de la red interna, qué puede hacer cada usuario de la base.
# Lo ejecuta tests/infrastructure/check.sh; no se usa a mano.
set -eu
umask 077
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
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

DENIED="permission denied"
OWNERS="SELECT string_agg(DISTINCT tableowner, ',') FROM pg_tables WHERE schemaname = 'public'"

expect_equal "NFR-08 the API reads its database" "readable" "$(as_api taskflow_api "SELECT 'readable' FROM (SELECT count(*) FROM tasks) AS t")"
expect_equal "NFR-08 the worker reads its database" "readable" \
  "$(as_worker taskflow_worker "SELECT 'readable' FROM (SELECT count(*) FROM owners) AS t")"
for database in taskflow_worker postgres template1; do
  expect_error "NFR-08 the API cannot enter $database" "$DENIED" "$(as_api "$database" 'SELECT 1')"
done
for database in taskflow_api postgres template1; do
  expect_error "NFR-08 the worker cannot enter $database" "$DENIED" "$(as_worker "$database" 'SELECT 1')"
done
expect_error "NFR-08 the API cannot create tables" "$DENIED" "$(as_api taskflow_api 'CREATE TABLE intruder (a int)')"
expect_error "NFR-08 the worker cannot create tables" "$DENIED" "$(as_worker taskflow_worker 'CREATE TABLE intruder (a int)')"
expect_error "NFR-08 the API cannot touch the migration history" "$DENIED" \
  "$(as_api taskflow_api 'SELECT count(*) FROM migrations.schema_migrations')"
expect_error "NFR-08 the worker cannot touch the migration history" "$DENIED" \
  "$(as_worker taskflow_worker 'SELECT count(*) FROM migrations.schema_migrations')"
expect_equal "NFR-08 the API does not own its tables" "taskflow_migrations" "$(as_api taskflow_api "$OWNERS")"
expect_equal "NFR-08 the worker does not own its tables" "taskflow_migrations" "$(as_worker taskflow_worker "$OWNERS")"
expect_error "NFR-08 a wrong password is rejected" "password authentication failed" \
  "$(query taskflow_api postgres_worker taskflow_api 'SELECT 1')"
expect_equal "NFR-08 the API queries have a time limit" "5s" "$(as_api taskflow_api 'SHOW statement_timeout')"
expect_equal "FR-12 PostgreSQL notices within a minute that an API connection is gone" "30 10 3" "$(as_api taskflow_api \
  "SELECT concat_ws(' ', current_setting('tcp_keepalives_idle'), current_setting('tcp_keepalives_interval'),
    current_setting('tcp_keepalives_count'))")"
expect_equal "NFR-08 the worker queries have a time limit" "5s" "$(as_worker taskflow_worker 'SHOW statement_timeout')"

expect_equal "pg_stat_statements works" "t" "$(as_admin taskflow_api 'SELECT count(*) > 0 FROM pg_stat_statements')"
expect_equal "pg_stat_statements keeps no passwords" "0" \
  "$(as_admin taskflow_api "SELECT count(*) FROM pg_stat_statements WHERE query ILIKE 'alter role%'")"

# Provoca un correo repetido, una regla rota y una consulta lenta, con parámetros como los envía la API.
# check.sh busca después "private-marker" en los registros. Nada queda guardado.
NEW_USER="INSERT INTO users (id, name, email, password_hash, created_at, updated_at)
VALUES (uuidv7(), \$1, \$2, \$3, now(), now())"
provoked=$(as_api taskflow_api "BEGIN;
$NEW_USER \\bind 'private-marker' 'private-marker@example.com' 'private-marker-hash' \\g
$NEW_USER \\bind 'private-marker' 'private-marker@example.com' 'private-marker-hash' \\g
ROLLBACK;
$NEW_USER \\bind '' 'private-marker@example.com' 'private-marker-hash' \\g
SELECT pg_sleep(0.6), \$1 \\bind 'private-marker' \\g")
expect_error "a repeated email is rejected" "users_email_key" "$provoked"
expect_error "an empty name is rejected" "users_name_check" "$provoked"

exit "$failures"
