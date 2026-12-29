#!/bin/sh
# Lo ejecuta tests/infrastructure/migrations.sh dentro del contenedor de herramientas; no se usa a mano.
set -eu
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
export PGHOST=127.0.0.1 PGUSER=postgres

migrate() {
  DATABASE_URL="postgres://postgres@127.0.0.1:5432/test_$1?sslmode=disable" dbmate --wait --no-dump-schema \
    --migrations-table migrations.schema_migrations --migrations-dir "database/$1/migrations" "$2" > /dev/null
}

# Las líneas \restrict llevan un valor al azar en cada volcado.
schema() { pg_dump --schema-only --schema public "test_$1" | grep -vE '^\\(un)?restrict '; }

for database in api worker; do
  migrate "$database" up
  schema "$database" > "/tmp/$database.first"
  # La última, sola: si su vuelta está vacía, aplicarla otra vez falla.
  migrate "$database" rollback
  migrate "$database" up
  schema "$database" > "/tmp/$database.last"
  expect_equal "undoing only the last migration of $database works" "" \
    "$(diff "/tmp/$database.first" "/tmp/$database.last" || true)"
  for _ in "database/$database/migrations"/*.sql; do migrate "$database" rollback; done
  tables=$(psql --no-psqlrc -At --dbname "test_$database" \
    --command "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace")
  expect_equal "rolling back $database leaves nothing behind" "0" "$tables"
  migrate "$database" up
  schema "$database" > "/tmp/$database.second"
  expect_equal "applying $database again gives the same schema" "" \
    "$(diff "/tmp/$database.first" "/tmp/$database.second" || true)"
  psql --no-psqlrc --quiet -At --set ON_ERROR_STOP=1 --dbname "test_$database" --single-transaction \
    --file "tests/infrastructure/constraints-$database.sql" || report_failure "constraints of $database" "no errors" "see above"
done

exit "$failures"
