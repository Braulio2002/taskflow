#!/usr/bin/env bash
# Todo lo que se revisa sin ejecutar el worker. CI ejecuta este mismo archivo, así los dos dan la misma respuesta.
# Uso: bash worker/check.sh
set -euo pipefail
cd "$(dirname "$0")"
# En Windows, import-linter no puede escribir sus marcos con la codificación del sistema y termina con error.
export PYTHONUTF8=1

uv run --locked ruff format --check
uv run --locked ruff check
uv run --locked mypy
# Que cada capa solo conozca a las de adentro.
uv run --locked lint-imports
# Código que nadie usa, y dependencias que sobran o que faltan declarar.
uv run --locked vulture
uv run --locked deptry src
