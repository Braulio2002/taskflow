#!/bin/sh
# Lo ejecuta tests/mutation/run.sh dentro de un contenedor, sobre una copia.
set -eu
cp tests/mutation/stryker.config.json tests/mutation/vitest.mutation.config.mjs api/
cd api
npm ci --no-audit --no-fund --loglevel error > /dev/null
# Stryker se instala solo aquí: si fuera una dependencia de la API, también pesaría al construir su imagen.
npm install --no-save --no-audit --no-fund --loglevel error \
  @stryker-mutator/core@10.1.1 @stryker-mutator/vitest-runner@10.1.1 > /dev/null
exec npx stryker run
