#!/usr/bin/env bash
# Muestra cada segundo cuántas tareas tienen distintas la API y el worker, y cuántos eventos faltan enviar.
# Para verlo moverse: apaga la cola con «docker compose stop rabbitmq», cambia unas tareas y vuelve a encenderla.
# Uso, con el sistema en marcha: bash scripts/demo/watch-copy.sh [segundos]. Se detiene con Ctrl+C o a los 10 minutos.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# Con un límite: si se cierra la ventana sin Ctrl+C, el contenedor no se queda consultando las bases.
SECONDS_TO_WATCH=${1:-600}
if [[ ! "$SECONDS_TO_WATCH" =~ ^[0-9]+$ ]]; then
  printf 'Los segundos van con números: bash scripts/demo/watch-copy.sh 60\n' >&2
  exit 2
fi

if [[ -z "$(docker compose ps --status running --quiet postgres)" ]]; then
  printf 'El sistema no está en marcha. Levántalo con: docker compose up --build\n' >&2
  exit 1
fi

# El contenedor de herramientas es el único que entra a las dos bases.
tar -cf - tests/infrastructure/databases.sh scripts/demo/watch-copy-inside.sh |
  docker compose run --rm --no-deps -T --workdir /tmp migrations \
    -c "tar -xf - && exec sh scripts/demo/watch-copy-inside.sh $SECONDS_TO_WATCH" 2> /dev/null
