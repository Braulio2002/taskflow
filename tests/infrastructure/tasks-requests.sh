#!/usr/bin/env bash
# Lo que hace una persona con sus tareas, por la puerta de entrada. Se carga con ".", después de containers.sh y requests.sh.
TOKEN=""
OWNER=""

# sign_up <nombre>: crea una cuenta y deja en TOKEN y OWNER con qué seguir. Imprime el código HTTP.
sign_up() {
  local answer
  answer=$(send /api/v1/users \
    "{\"name\":\"$1\",\"email\":\"system-$(random_id)@example.com\",\"password\":\"$(random_id)\"}")
  printf '%s' "$(field accessToken)" > "$ANSWERS/token"
  printf '%s' "$(field id)" > "$ANSWERS/owner"
  printf '%s' "$answer"
}
load_person() {
  TOKEN=$(cat "$ANSWERS/token")
  OWNER=$(cat "$ANSWERS/owner")
}

# as_person <método> <ruta> [json]: imprime el código HTTP
as_person() {
  local method=$1 path=$2 body=${3:-}
  local options=(--request "$method" --header "Authorization: Bearer $TOKEN")
  if [[ -n "$body" ]]; then
    printf '%s' "$body" > "$ANSWERS/sent"
    options+=(--header 'Content-Type: application/json' --data-binary @sent)
  fi
  ask "/api/v1$path" "${options[@]}"
}

# create_task <título>: imprime su identificador, o nada si no se creó. Quien lo use lo nota en su siguiente comprobación.
create_task() {
  as_person POST /tasks "{\"title\":\"$1\"}" > /dev/null
  field id || true
}

# wait_for_report <identificador>: espera a que salga o falle, y lo deja como última respuesta
wait_for_report() {
  for _ in $(seq 70); do
    as_person GET "/reports/$1" > /dev/null
    [[ "$(field status)" =~ ^(ready|failed)$ ]] && break
    sleep 0.5
  done
}

# request_report: pide uno, espera a que termine y lo deja como última respuesta. Imprime su identificador.
request_report() {
  local id
  as_person POST /reports '{"timeZone":"America/Lima"}' > /dev/null
  id=$(field id || true)
  wait_for_report "$id"
  printf '%s' "$id"
}

# copies_match: cuántas tareas de la persona están igual en la API y en el worker, o en qué se diferencian
copies_match() {
  in_tools "exec sh tests/infrastructure/copies-inside.sh '$OWNER'" 2> "$ANSWERS/copies.log" ||
    cat "$ANSWERS/copies.log"
}
