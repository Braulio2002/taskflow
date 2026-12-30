#!/usr/bin/env bash
# Pruebas de mutación: cambia el dominio y los casos de uso a propósito y cuenta cuántos cambios detectan las pruebas
# unitarias. Todo pasa en una copia dentro de un contenedor: el código del proyecto no se toca. Falla con menos del 70 %.
# Uso: bash tests/mutation/run.sh [api|worker]. Sin nada, las dos, y tarda unos cinco minutos.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
API_IMAGE=node:24.24.0-alpine3.25@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
WORKER_IMAGE=python:3.14.11-alpine3.25@sha256:9d944bbbe74e157fd2489f44c5217fdf29c5edde90a11f1a99626570ae0ce193

# mutate <servicio> <imagen>: con una copia de lo que Git publica de ese servicio, y de nada más
mutate() {
  git -c core.quotePath=false ls-files --cached --others --exclude-standard --deduplicate -- \
    "$1" contracts tests/mutation |
    tar -cf - -T - |
    docker run --rm --interactive --entrypoint sh "$2" -c \
      "mkdir /tmp/copy && cd /tmp/copy && tar -xf - && exec sh tests/mutation/$1-inside.sh"
}

case "${1:-both}" in
  api) mutate api "$API_IMAGE" ;;
  worker) mutate worker "$WORKER_IMAGE" ;;
  both)
    mutate api "$API_IMAGE"
    mutate worker "$WORKER_IMAGE"
    ;;
  *)
    printf 'Uso: bash tests/mutation/run.sh [api|worker]\n' >&2
    exit 2
    ;;
esac
