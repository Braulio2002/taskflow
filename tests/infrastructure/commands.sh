#!/usr/bin/env bash
# Comprueba, con el sistema en marcha y las imágenes reales, las dos tareas que ejecuta quien opera: crear una cuenta de
# demostración y borrar una cuenta. Usa solo la cuenta que crea, y la deja borrada.
# Uso: bash tests/infrastructure/commands.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
trap 'rm -rf "$ANSWERS"' EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/containers.sh
. tests/infrastructure/containers.sh
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh
# shellcheck source=tests/infrastructure/tasks-requests.sh
. tests/infrastructure/tasks-requests.sh

# printed <etiqueta>: lo que la tarea escribió junto a esa etiqueta
printed() { sed -n "s/^ *$1: *//p" "$ANSWERS/demo" | tr -d '\r'; }
sign_in() { send /api/v1/sessions "{\"email\":\"$email\",\"password\":\"$password\"}"; }
# delete_account <confirmación>: como si se escribiera en la consola. Imprime la última frase, sin la pregunta.
delete_account() {
  printf '%s\n%s\n' "$email" "$1" |
    docker compose run --rm --no-deps -T delete-account 2> "$ANSWERS/delete.log" | tail -n 1 | sed 's/^.*confirmar: //'
}
# in_journal: cuántas líneas del diario de borrados son de esta cuenta, con la fecha y su identificador y nada más.
# Es la única constancia: los registros de la tarea se van con su contenedor.
in_journal() {
  docker compose run --rm --no-deps -T --entrypoint cat delete-account /deletions/accounts.log 2> "$ANSWERS/journal.log" |
    grep -cE "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z $OWNER\$" || true
}

docker compose run --rm --no-deps -T demo-data > "$ANSWERS/demo" 2> "$ANSWERS/demo.log"
email=$(printed Correo)
password=$(printed Contraseña)
expect_equal "the demo account can sign in" "201" "$(sign_in)"
TOKEN=$(field accessToken)
OWNER=$(field id)
expect_equal "FR-12 the worker has its 24 tasks, as if a person had written them" "24 tasks, all equal" "$(copies_match)"
expect_equal "the password is not in the logs" "0" "$(grep -cF -- "$password" "$ANSWERS/demo.log" || true)"

expect_equal "nothing is deleted if the confirmation is another address" \
  "Los correos no coinciden. No se borró nada." "$(delete_account "other-$email")"
expect_equal "and the account is still there" "201" "$(sign_in)"
expect_equal "an account is deleted when its address is written twice" "Cuenta borrada." "$(delete_account "$email")"
expect_equal "the deletion is written down in the journal" "1" "$(in_journal)"
expect_equal "the address is not in the logs" "0" "$(grep -cF -- "$email" "$ANSWERS/delete.log" || true)"
expect_equal "nobody can sign in to it" "401" "$(sign_in)"
expect_equal "FR-12 nothing of it is left in the API nor in the worker" "0 tasks, all equal" "$(copies_match)"

if ((failures > 0)); then
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
