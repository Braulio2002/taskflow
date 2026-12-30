#!/bin/sh
# Respalda lo que cada persona guarda en la API, su cuenta y sus tareas, cifrado con age para una clave pública.
# Uso: docker compose run --rm backup
# Las sesiones, los reportes y los eventos no van: son temporales o se vuelven a generar.
# La base del worker tampoco: se reconstruye sola (ADR 0003).
set -eu
umask 077

BACKUPS=/backups

log() {
  printf '{"level":"info","service":"backup","message":"%s"}\n' "$1"
}

fail() {
  printf '{"level":"error","service":"backup","message":"%s"}\n' "$1" >&2
  exit 1
}

recipient=${TASKFLOW_BACKUP_RECIPIENT:-}
case "$recipient" in
  age1*) ;;
  *) fail "TASKFLOW_BACKUP_RECIPIENT must be an age public key (age1...). No backup was made" ;;
esac

name="taskflow-api-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
partial="$BACKUPS/.$name.partial"
work=$(mktemp -d)
trap 'rm -rf "$work" "$partial"' EXIT
trap 'exit 1' INT TERM

PGPASSFILE="$work/pgpass"
export PGPASSFILE
printf 'postgres:5432:taskflow_api:taskflow_api:%s\n' "$(cat /run/secrets/postgres_api)" > "$PGPASSFILE"

# Una tubería escondería el fallo de pg_dump. Con un canal con nombre se revisa cada uno, y nada queda sin cifrar en disco.
mkfifo "$work/dump"
pg_dump --host postgres --username taskflow_api --dbname taskflow_api --no-password \
  --data-only --format=custom --table=public.users --table=public.tasks > "$work/dump" &
dump=$!
age --encrypt --recipient "$recipient" --output "$partial" < "$work/dump" || fail "Could not encrypt. No backup was made"
wait "$dump" || fail "pg_dump failed. No backup was made"
[ "$(head -n 1 "$partial")" = "age-encryption.org/v1" ] || fail "The result is not an age file. No backup was made"

# La suma permite comprobar una copia en otro equipo sin la clave privada: sha256sum -c.
sum=$(sha256sum "$partial")
printf '%s  %s\n' "${sum%% *}" "$name" > "$BACKUPS/$name.sha256"
# El nombre definitivo aparece solo cuando el archivo está completo.
mv "$partial" "$BACKUPS/$name"
log "backup written: $name"
