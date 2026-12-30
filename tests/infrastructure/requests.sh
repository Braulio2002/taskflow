#!/usr/bin/env bash
# Peticiones a TaskFlow por su única puerta de entrada. Se carga con ".", no se ejecuta.
# Quien lo carga define antes ANSWERS, la carpeta donde queda la última respuesta.
URL="http://$(docker compose port web 8080)"

# from_answers <opciones de curl>: curl trabaja dentro de la carpeta, con nombres sueltos. En Windows es un
# programa nativo y no entiende una ruta como /tmp/… de Git Bash.
from_answers() { (cd "$ANSWERS" && curl --silent --max-time 15 "$@") || true; }

# ask <ruta> [opciones de curl]: imprime el código HTTP. Las cabeceras y el cuerpo quedan en archivos.
ask() {
  local path=$1
  shift
  : > "$ANSWERS/headers"
  : > "$ANSWERS/body"
  from_answers --dump-header headers --output body --write-out '%{http_code}' "$@" "$URL$path"
}

# send <ruta> <json> [opciones de curl]: envía datos como lo hace la web
send() {
  local path=$1 body=$2
  shift 2
  printf '%s' "$body" > "$ANSWERS/sent"
  ask "$path" --header 'Content-Type: application/json' --header 'Sec-Fetch-Site: same-origin' \
    --data-binary @sent "$@"
}

# header <nombre>: el valor de una cabecera de la última respuesta, una línea por cada vez que vino
header() {
  tr -d '\r' < "$ANSWERS/headers" |
    awk -v name="$1" 'tolower(substr($0, 1, length(name) + 1)) == tolower(name ":") { print substr($0, length(name) + 3) }'
}

# field <nombre>: el texto de un campo del cuerpo de la última respuesta
field() { grep -oE "\"$1\":\"[^\"]*\"" "$ANSWERS/body" | head -n 1 | cut -d '"' -f 4; }

# number <nombre>: el valor de un número del cuerpo de la última respuesta
number() { grep -oE "\"$1\":[0-9]+" "$ANSWERS/body" | head -n 1 | cut -d ':' -f 2; }

# random_id: un UUID v4
random_id() {
  printf '%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x' $RANDOM $RANDOM $RANDOM \
    $((RANDOM % 4096)) $((RANDOM % 4096)) $RANDOM $RANDOM $RANDOM
}
