#!/usr/bin/env bash
# Busca vulnerabilidades graves, ya corregidas por su autor, en las imágenes que usa el sistema.
# Uso, después de "docker compose build --no-cache", que trae los parches nuevos: bash scripts/scan-images.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
ROOT=$(pwd -W 2> /dev/null || pwd)

TRIVY=$(sed -n 's/^TRIVY=//p' scripts/check-repository.sh)
# En una variable, para que el script se detenga si Compose falla. Dentro de "< <(…)" ese error se pierde.
list=$(docker compose config --images | sort -u)
images=()
while IFS= read -r image; do images+=("$image"); done <<< "$list"

# Todas en un contenedor: así la lista de vulnerabilidades se descarga una sola vez.
docker run --rm --volume /var/run/docker.sock:/var/run/docker.sock --volume "$ROOT:/repo:ro" --workdir /repo \
  --entrypoint sh "$TRIVY" -c '
    status=0
    for image in "$@"; do
      printf "\n== %s\n" "$image"
      trivy image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 \
        --ignorefile .trivyignore.yaml "$image" || status=1
    done
    exit "$status"' scan "${images[@]}"
