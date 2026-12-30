#!/usr/bin/env bash
# En una copia aparte de TaskFlow: crea datos, los respalda, sigue cambiando cosas, restaura y comprueba qué quedó.
# También comprueba que un respaldo o una restauración que falla no deja nada a medias, y mide cuánto tarda volver.
# Uso: bash tests/infrastructure/backup.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
export COMPOSE_PROJECT_NAME=taskflow-backup TASKFLOW_PORT=8093 TASKFLOW_BACKUP_RECIPIENT="" COMPOSE_PROGRESS=quiet
ANSWERS=$(mktemp -d)
# Solo borra la copia de esta prueba. Sin el perfil, los volúmenes que solo usan las tareas se quedarían.
remove_copy() { docker compose --profile tasks down --volumes; }
trap 'remove_copy > /dev/null 2>&1 || true; rm -rf "$ANSWERS"' EXIT
# Una orden que falla fuera de una comprobación termina la prueba. Sin esto, lo haría sin decir dónde.
trap 'printf "the test stopped at line %s\n" "$LINENO" >&2' ERR
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/containers.sh
. tests/infrastructure/containers.sh

# Primero se borra lo que haya dejado una vez anterior que se cortó.
remove_copy
# La imagen de las tareas se construye siempre, para probar los scripts de ahora. Las demás, solo si faltan.
docker compose build --quiet secrets
docker compose up --detach > /dev/null 2>&1
expect_equal "the copy of TaskFlow starts" "healthy healthy" \
  "$(wait_for web '{{.State.Health.Status}}' '^healthy$') $(wait_for worker '{{.State.Health.Status}}' '^healthy$')"

# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

# Claves de usar y tirar: solo existen mientras dura la prueba.
for name in key other-key; do
  docker run --rm --entrypoint age-keygen taskflow-tools > "$ANSWERS/$name" 2> /dev/null
done

# task_run <servicio> <argumentos>: una tarea de Compose sin levantar nada más
task_run() { docker compose run --rm --no-deps -T "$@" 2>&1; }
# in_backups <orden>: en el volumen de los respaldos
in_backups() { docker compose run --rm --no-deps -T --entrypoint sh backup -c "cd /backups && $1" < /dev/null; }
# error_of <salida>: el mensaje del primer error de una tarea, hasta su primer punto
error_of() { grep -oE '"message":"[^".]+' <<< "$1" | head -n 1 | cut -d '"' -f 4; }
# new_backup: hace un respaldo e imprime su nombre. Si falla, muestra por qué.
new_backup() {
  local output
  output=$(task_run backup < /dev/null) || { printf '%s\n' "$output" >&2 && return 1; }
  grep -oE 'taskflow-api-[0-9TZ]+\.dump\.age' <<< "$output"
}
# backup_error: por qué no se pudo hacer un respaldo, o nada si se hizo
backup_error() {
  local output
  output=$(task_run backup < /dev/null) || error_of "$output"
}
# restore_with <archivo> <clave>: el mensaje del primer error, o el resumen si funcionó
restore_with() {
  local output
  if output=$(task_run restore "$1" < "$2"); then
    grep -oE 'restored [^"]+' <<< "$output"
  else
    error_of "$output"
  fi
}
# delete_account <correo>: su última frase, si la borró
delete_account() { printf '%s\n%s\n' "$1" "$1" | task_run delete-account | grep -o 'Cuenta borrada.' || true; }
# repeat_deletions: su resumen si terminó bien, o el error si terminó mal
repeat_deletions() {
  local output
  if output=$(task_run delete-account --repeat < /dev/null); then
    grep -o 'Cuentas en la lista.*' <<< "$output"
  else
    error_of "$output"
  fi
}
# ask_api <sql>: en la base de la API, con el administrador. Va directo al contenedor de PostgreSQL: in_tools envía la
# carpeta de pruebas, y tar termina con error si alguien guarda un archivo de esa carpeta mientras la lee.
ask_api() {
  docker compose exec -T postgres sh -c 'PGPASSWORD=$(cat /run/secrets/postgres_admin) exec psql --username postgres \
    --dbname taskflow_api --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1' <<< "$1"
}
tasks_of_ana() {
  ask_api "SELECT title, status, created_at, completed_at FROM tasks WHERE user_id = '$ana' ORDER BY title"
}
# everything: lo que hay en las tablas que una restauración reemplaza
everything() {
  ask_api 'SELECT id, email, last_sequence FROM users ORDER BY id; SELECT * FROM tasks ORDER BY id;
    SELECT id, revoked_at FROM sessions ORDER BY id'
}
# hold_accounts: ocupa la tabla de las cuentas hasta 6 segundos después de que la restauración la pida. Es más de lo que
# puede esperar el usuario de la API: 3 segundos por un bloqueo y 5 por consulta. Falla si nadie la pide en un minuto.
hold_accounts() {
  ask_api "BEGIN; LOCK TABLE users IN ACCESS SHARE MODE;
    DO \$\$ BEGIN
      FOR attempt IN 1..600 LOOP
        IF EXISTS (SELECT FROM pg_locks WHERE relation = 'users'::regclass AND NOT granted) THEN
          PERFORM pg_sleep(6);
          RETURN;
        END IF;
        PERFORM pg_sleep(0.1);
      END LOOP;
      RAISE EXCEPTION 'nobody asked for the accounts';
    END \$\$; COMMIT"
}
# account <nombre> <correo> <clave>: la crea y deja su token, su id y su cookie
account() {
  send /api/v1/users "{\"name\":\"$1\",\"email\":\"$2\",\"password\":\"$3\"}"
  TOKEN=$(field accessToken)
  OWNER=$(field id)
}
sign_in() { send /api/v1/sessions "{\"email\":\"$1\",\"password\":\"$2\"}"; }

email="ana-$(random_id)@example.com"
late_email="beto-$(random_id)@example.com"
deleted_email="carla-$(random_id)@example.com"
unannounced_email="david-$(random_id)@example.com"
password=$(random_id)

expect_equal "without a public key there is no backup" \
  "TASKFLOW_BACKUP_RECIPIENT must be an age public key (age1" "$(backup_error)"
expect_equal "and nothing is written" "" "$(in_backups 'ls -A')"
expect_equal "repeating the deletions without the list fails: it is not an empty list" \
  "There is no list of deleted accounts" "$(repeat_deletions)"

account Carla "$deleted_email" "$password" > "$ANSWERS/code"
carla=$OWNER
create_task 'De una cuenta que se borra después del respaldo' > /dev/null
account Ana "$email" "$password" > "$ANSWERS/code"
cookie=$(header Set-Cookie | cut -d ';' -f 1)
ana=$OWNER
finished=$(create_task 'Terminada antes del respaldo')
create_task 'Pendiente antes del respaldo' > /dev/null
removed=$(create_task 'Se borra después del respaldo')
as_person PUT "/tasks/$finished/status" '{"status":"in_progress"}' > /dev/null
as_person PUT "/tasks/$finished/status" '{"status":"completed"}' > /dev/null
request_report > /dev/null
expect_equal "the worker has its copy before the backup" "ready 3" "$(field status) $(number total)"
saved=$(tasks_of_ana)

TASKFLOW_BACKUP_RECIPIENT=$(sed -n 's/^# public key: //p' "$ANSWERS/key")
export TASKFLOW_BACKUP_RECIPIENT
ask_api 'REVOKE SELECT ON tasks FROM taskflow_api'
expect_equal "when pg_dump fails there is no backup" "pg_dump failed" "$(backup_error)"
expect_equal "and neither a file nor a checksum is left" "" "$(in_backups 'ls -A')"
ask_api 'GRANT SELECT ON tasks TO taskflow_api'

file=$(new_backup)
expect_equal "the backup is one encrypted file and its checksum" "$file $file.sha256 " \
  "$(in_backups 'ls -A' | tr '\n' ' ')"
expect_equal "the file is encrypted with age and matches its checksum" "age-encryption.org/v1 $file: OK" \
  "$(in_backups "head -n 1 $file; sha256sum -c $file.sha256" | tr '\n' ' ' | sed 's/ $//')"

expect_equal "after the backup, a task is deleted" "204" "$(as_person DELETE "/tasks/$removed")"
expect_equal "and an account" "Cuenta borrada." "$(delete_account "$deleted_email")"
create_task 'Creada después del respaldo' > /dev/null
request_report > /dev/null
account Beto "$late_email" "$password" > "$ANSWERS/code"
changed=$(everything)

# Un byte distinto cerca del final, en una copia sin suma y en otra con la suma del original.
in_backups "cp $file altered.age && printf 'x' | dd of=altered.age bs=1 conv=notrunc \
  seek=\$((\$(stat -c %s altered.age) - 20)) 2> /dev/null && cp altered.age bad-sum.age &&
  sed 's/$file/bad-sum.age/' $file.sha256 > bad-sum.age.sha256" > /dev/null
expect_equal "an altered file is rejected by age" "Could not decrypt: wrong key or altered file" \
  "$(restore_with altered.age "$ANSWERS/key")"
expect_equal "and by its checksum" "The file does not match its checksum" \
  "$(restore_with bad-sum.age "$ANSWERS/key")"
expect_equal "another private key does not open it" "Could not decrypt: wrong key or altered file" \
  "$(restore_with "$file" "$ANSWERS/other-key")"
expect_equal "without the private key nothing opens" "No private key was given" \
  "$(restore_with "$file" /dev/null)"
# La tabla ya no acepta una fila del respaldo, como pasaría con uno anterior a una migración. Falla cuando la
# restauración ya borró las cuentas y cargó las del respaldo.
ask_api "ALTER TABLE tasks ADD CONSTRAINT rejects_the_backup CHECK (title <> 'Pendiente antes del respaldo') NOT VALID"
expect_equal "a restore that fails halfway is rolled back" "The restore failed and was rolled back" \
  "$(restore_with "$file" "$ANSWERS/key")"
expect_equal "after those attempts, nothing changed" "$changed" "$(everything)"
ask_api 'ALTER TABLE tasks DROP CONSTRAINT rejects_the_backup'

before_restore=$(($(date +%s) * 1000))
started=$(date +%s)
docker compose stop web > /dev/null 2>&1
expect_equal "the backup is restored" "restored 2 accounts and 4 tasks" "$(restore_with "$file" "$ANSWERS/key")"
expect_equal "every session is closed" "0" "$(ask_api 'SELECT count(*) FROM sessions')"
expect_equal "the counter of each person jumps to the current time" "t" \
  "$(ask_api "SELECT bool_and(last_sequence >= $before_restore) FROM users")"
expect_equal "no event from before is left to publish" "0" "$(ask_api 'SELECT count(*) FROM outbox_events')"
docker compose start web > /dev/null 2>&1
wait_for web '{{.State.Health.Status}}' '^healthy$' > /dev/null
finished_at=$(date +%s)

expect_equal "the old session cannot be renewed" "401" \
  "$(send /api/v1/sessions/current/tokens '{}' --header "Cookie: $cookie")"
expect_equal "the account created after the backup is gone" "401" "$(sign_in "$late_email" "$password")"
expect_equal "the account deleted after the backup is back" "201" "$(sign_in "$deleted_email" "$password")"
TOKEN=$(field accessToken)
request_report > /dev/null
expect_equal "and the worker has a copy of it again" "ready 1" "$(field status) $(number total)"
expect_equal "until the deletions are repeated" "Cuentas en la lista: 1. Borradas ahora: 1." "$(repeat_deletions)"
expect_equal "and then nobody can sign in to it" "401" "$(sign_in "$deleted_email" "$password")"
OWNER=$carla
expect_equal "FR-12 and nothing of it is left in the worker" "0 tasks, all equal" "$(copies_match)"

expect_equal "the person signs in with the same password" "201" "$(sign_in "$email" "$password")"
TOKEN=$(field accessToken)
OWNER=$ana
expect_equal "the tasks of the backup are back" "$saved" "$(tasks_of_ana)"
request_report > /dev/null
expect_equal "a new report matches the restored tasks" "ready 3 2 1" \
  "$(field status) $(number total) $(number pending) $(number completed)"
expect_equal "FR-12 and the copy of the worker has corrected itself" "3 tasks, all equal" "$(copies_match)"

# Una cuenta que se borra con la cola apagada, y un respaldo que ya no la trae. Repetir los borrados no avisaría al
# worker, porque la cuenta no volvió: solo queda el aviso que espera en la base, y restaurar no debe perderlo.
account David "$unannounced_email" "$password" > "$ANSWERS/code"
create_task 'De una cuenta que se borra con la cola apagada' > /dev/null
request_report > /dev/null
expect_equal "the worker has a copy of another account" "ready 1" "$(field status) $(number total)"
docker compose stop rabbitmq
expect_equal "it is deleted while the queue is down" "Cuenta borrada." "$(delete_account "$unannounced_email")"
file=$(new_backup)
hold_accounts &
holder=$!
expect_equal "a restore can wait for longer than the API is allowed to" "restored 1 accounts and 3 tasks" \
  "$(restore_with "$file" "$ANSWERS/key")"
wait "$holder"
expect_equal "the notice of the deleted account is still waiting" "account.deleted $OWNER" \
  "$(ask_api "SELECT event_type || ' ' || user_id FROM outbox_events WHERE published_at IS NULL")"
docker compose start rabbitmq
wait_for rabbitmq '{{.State.Health.Status}}' '^healthy$' > /dev/null
expect_equal "FR-12 and once the queue is back, the worker deletes its copy" "0 tasks, all equal" "$(copies_match)"

# Los pasos de docs/operations.md para cambiar la clave del administrador, con los dos signos que el archivo de claves
# de PostgreSQL usa para otra cosa.
chosen="with:colon\\and-backslash-$(openssl rand -hex 6)"
ask_api "ALTER ROLE postgres PASSWORD '$chosen'"
printf '%s' "$chosen" |
  docker compose run --rm -T secrets -c 'cat > /secrets/originals/postgres_admin' > /dev/null 2>&1
expect_equal "the administrator can choose a password with a colon and a backslash" "yes" \
  "$(if docker compose up --detach --wait > /dev/null 2>&1; then echo yes; else echo no; fi)"

remove_copy
expect_equal "nothing of the copy is left on the disk" "" \
  "$(docker volume ls --quiet --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")"

printf 'RTO measured: %s seconds, from stopping the web to having it back with the backup restored\n' \
  "$((finished_at - started))"
if ((failures > 0)); then
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
