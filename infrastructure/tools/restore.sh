#!/bin/sh
# Reemplaza las cuentas y las tareas de la API por las de un respaldo, en una sola transacción.
# La clave privada entra por la entrada estándar o montada en /run/backup-key, nunca como argumento.
# Uso: docker compose run --rm -T restore <archivo> < clave-privada.txt
set -eu
umask 077

BACKUPS=/backups

log() {
  printf '{"level":"info","service":"restore","message":"%s"}\n' "$1"
}

fail() {
  printf '{"level":"error","service":"restore","message":"%s"}\n' "$1" >&2
  exit 1
}

[ "$#" -eq 1 ] || fail "Name the backup file: restore <file>"
case "$1" in
  */*) file=$1 ;;
  *) file="$BACKUPS/$1" ;;
esac
[ -f "$file" ] || fail "No such backup file"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM

if [ -f "$file.sha256" ]; then
  (cd "$(dirname "$file")" && sha256sum -c -s "$(basename "$file").sha256") ||
    fail "The file does not match its checksum. Nothing was changed"
fi

key=/run/backup-key
if [ ! -s "$key" ]; then
  [ ! -t 0 ] || fail "Send the private key through standard input or mount it at /run/backup-key"
  key="$work/key"
  cat > "$key"
  [ -s "$key" ] || fail "No private key was given. Nothing was changed"
fi

# Se descifra entero antes de tocar la base: age falla si el archivo se alteró o la clave no es la suya.
age --decrypt --identity "$key" --output "$work/dump" "$file" ||
  fail "Could not decrypt: wrong key or altered file. Nothing was changed"
rm -f "$work/key"
pg_restore --data-only --file="$work/data.sql" "$work/dump" || fail "The backup cannot be read. Nothing was changed"

# Borrar las personas borra en cascada sus sesiones, tareas y reportes: nadie sigue con la sesión abierta.
# Los eventos sin enviar ya no valen, porque cada copia del worker se pedirá entera. Se queda el aviso de una cuenta
# borrada, que el worker todavía necesita para borrar la suya.
# Los topes del usuario de la API (5 segundos por consulta y 3 por bloqueo) se quitan solo en esta transacción: con
# muchas tareas, borrarlas tarda más.
cat > "$work/before.sql" <<'SQL'
SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = 0;
LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;
DELETE FROM public.outbox_events WHERE published_at IS NOT NULL OR event_type <> 'account.deleted';
DELETE FROM public.sign_in_attempts;
DELETE FROM public.users;
SQL
# El contador salta a la hora actual en milisegundos: queda por encima de todo lo que el worker ya vio, y el hueco
# hace que pida la copia completa en el siguiente reporte (ADR 0003).
cat > "$work/after.sql" <<'SQL'
UPDATE public.users
SET last_sequence = greatest(last_sequence + 1, (extract(epoch FROM clock_timestamp()) * 1000)::bigint);
SQL

PGPASSFILE="$work/pgpass"
export PGPASSFILE
printf 'postgres:5432:taskflow_api:taskflow_api:%s\n' "$(cat /run/secrets/postgres_api)" > "$PGPASSFILE"

# as_api <argumentos de psql>: sin el detalle de los errores, que puede llevar correos o títulos.
as_api() {
  psql --host postgres --username taskflow_api --dbname taskflow_api --no-password --no-psqlrc --quiet \
    --set ON_ERROR_STOP=1 --set VERBOSITY=terse --set SHOW_CONTEXT=never "$@"
}

as_api --single-transaction --output /dev/null \
  --file "$work/before.sql" --file "$work/data.sql" --file "$work/after.sql" ||
  fail "The restore failed and was rolled back. Nothing was changed"

totals=$(as_api --tuples-only --no-align --command \
  "SELECT (SELECT count(*) FROM users) || ' accounts and ' || (SELECT count(*) FROM tasks) || ' tasks'")
log "restored $totals"
log "now repeat the account deletions: docker compose run --rm delete-account --repeat"
