#!/bin/sh
# Prepara los roles y las dos bases, y aplica las migraciones pendientes.
# Uso: migrate.sh [up | rollback api | rollback worker | status]
set -eu
umask 077

SECRETS=/run/secrets
HOST=postgres
PGPASSFILE=$(mktemp)
export PGPASSFILE
trap 'rm -f "$PGPASSFILE"' EXIT

# En este archivo, `:` separa y `\` escapa. La clave del administrador la puede elegir una persona.
printf '%s:5432:*:postgres:%s\n' "$HOST" "$(sed 's/[\\:]/\\&/g' "$SECRETS/postgres_admin")" > "$PGPASSFILE"

fail() {
  printf '{"level":"error","service":"migrations","message":"%s"}\n' "$1" >&2
  exit 1
}

prepare_roles() {
  # Sin esta revisión, un archivo que falta dejaría al rol sin contraseña y sin ningún error.
  for name in postgres_migrations postgres_api postgres_worker; do
    [ -s "$SECRETS/$name" ] || fail "Missing secret: $name"
  done
  if ! answer=$(psql --host "$HOST" --username postgres --dbname postgres --no-password \
    --no-psqlrc --quiet --tuples-only --command 'SELECT 1' 2>&1); then
    printf '%s\n' "$answer" >&2
    case "$answer" in
      *"password authentication failed"*)
        fail "PostgreSQL rejected the administrator password. If you changed it, write it again as docs/operations.md explains. If you deleted the secrets_originals volume, docker compose down -v starts over, but it deletes all the data"
        ;;
      *) fail "Could not connect to PostgreSQL. Your data is safe; try again with: docker compose up" ;;
    esac
  fi
  psql --host "$HOST" --username postgres --dbname postgres --no-password \
    --no-psqlrc --quiet --file /tools/roles.sql
}

# migrate_database <api|worker> <orden de dbmate>
migrate_database() {
  DATABASE_URL="postgres://taskflow_migrations:$(cat "$SECRETS/postgres_migrations")@$HOST:5432/taskflow_$1?sslmode=disable"
  export DATABASE_URL
  # El historial va en su propio esquema, donde los servicios no tienen permisos.
  dbmate --no-dump-schema --migration-lock --migrations-table migrations.schema_migrations \
    --migrations-dir "/database/$1/migrations" "$2"
  unset DATABASE_URL
}

case "${1:-up}" in
  up)
    prepare_roles
    migrate_database api migrate
    migrate_database worker migrate
    ;;
  rollback)
    case "${2:-}" in
      api | worker) migrate_database "$2" rollback ;;
      *) fail "Name the database: rollback api or rollback worker" ;;
    esac
    ;;
  status)
    migrate_database api status
    migrate_database worker status
    ;;
  *) fail "Unknown command: $1" ;;
esac
