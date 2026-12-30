#!/usr/bin/env bash
# Levanta el sistema como quien lo acaba de clonar, y comprueba que tarda menos de 5 minutos y ocupa menos de 2 GB
# (NFR-07). El tiempo solo vale en un equipo sin las imágenes ni la caché de Docker, como los de CI.
# Uso: bash tests/infrastructure/first-start.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

MAX_SECONDS=300
MAX_MEGABYTES=2000

# under <cifra> <límite>: «yes» si la cifra no llega al límite, o la cifra
under() { if (($1 < $2)); then printf 'yes'; else printf '%s' "$1"; fi; }

start=$SECONDS
docker compose up --build --detach --wait
elapsed=$((SECONDS - start))

running=$(docker compose ps --quiet)
# shellcheck disable=SC2086 # son varios identificadores, uno por contenedor
usage=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' $running)
# Docker escribe la memoria con su unidad pegada: 69.5MiB o 1.2GiB.
megabytes=$(printf '%s\n' "$usage" | awk '
  { factor = $2 ~ /GiB$/ ? 1073.74 : $2 ~ /MiB$/ ? 1.04858 : 0.001024; total += $2 * factor }
  END { printf "%.0f", total }')

printf '%s\n' "$usage"
printf 'ready in %s s, %s MB of memory\n' "$elapsed" "$megabytes"
expect_equal "NFR-07 the first start takes less than $MAX_SECONDS s" "yes" "$(under "$elapsed" "$MAX_SECONDS")"
expect_equal "NFR-07 it needs less than $MAX_MEGABYTES MB of memory" "yes" "$(under "$megabytes" "$MAX_MEGABYTES")"
exit "$((failures > 0))"
