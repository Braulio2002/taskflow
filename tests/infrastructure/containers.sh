#!/usr/bin/env bash
# Esperas y órdenes sobre los contenedores del sistema. Se carga con ".", no se ejecuta.

# container_of <servicio>: su contenedor, o el primero si tiene varias copias. También si ya terminó.
container_of() { docker compose ps --all --quiet "$1" | head -n 1; }

# wait_for <servicio> <dato> <patrón>: imprime el dato cuando cumple el patrón, o el último a los 2 minutos
wait_for() {
  local value="" container
  container=$(container_of "$1")
  for _ in $(seq 120); do
    value=$(docker inspect --format "$2" "$container")
    [[ "$value" =~ $3 ]] && break
    sleep 1
  done
  printf '%s' "$value"
}

# in_tools <orden>: la ejecuta en el contenedor de herramientas, el único que entra a las dos bases.
# Los scripts entran como un archivo comprimido y no montando la carpeta: así no importan los permisos del clon.
in_tools() {
  # tar termina en 1 si alguien guarda un archivo de la carpeta mientras la lee. No es un fallo: el paquete sale entero.
  { tar -cf - tests/infrastructure || (($? == 1)); } |
    docker compose run --rm --no-deps -T --workdir /tmp migrations -c "tar -xf - && $1"
}

# dead_letters: cuántos mensajes hay en cada cola de mensajes muertos, como los ve el operador. Sin la hora ni el nivel.
# Si la tarea falla, imprime su error, que pasa por la carpeta ANSWERS de quien la usa.
dead_letters() {
  docker compose run --rm --no-deps -T dead-letters 2> "$ANSWERS/dead-letters.log" |
    tr -d ' ' | grep -oE '"queue":"[^"]*","count":[0-9]+' || cat "$ANSWERS/dead-letters.log"
}
