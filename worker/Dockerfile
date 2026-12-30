# Se construye desde la raíz del repositorio: docker compose build worker
FROM ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv

FROM python:3.15.2-alpine3.25@sha256:1142f8d998f17781f98d18136dfa8f0793e30694ef1d495f3b64490b0efc570c AS build
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1
WORKDIR /app
COPY worker/pyproject.toml worker/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY worker/src ./src
# Instalado como un paquete más: la imagen final solo necesita copiar el entorno.
RUN uv sync --locked --no-dev --no-editable

FROM python:3.15.2-alpine3.25@sha256:1142f8d998f17781f98d18136dfa8f0793e30694ef1d495f3b64490b0efc570c
# Para ejecutar el worker sobra todo lo que instala paquetes, y es lo que más vulnerabilidades junta.
# La librería estándar llega sin compilar: con el disco de solo lectura, cada arranque y cada chequeo de salud la
# compilarían de nuevo.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/bin/pip* /usr/local/lib/python3.14/site-packages/pip* /usr/local/lib/python3.14/ensurepip \
  && python -m compileall -q /usr/local/lib/python3.14
# Sin PYTHONTZPATH, las zonas horarias saldrían del sistema de la imagen base y no del paquete fijado en uv.lock.
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONTZPATH=""
COPY --from=build /app/.venv /app/.venv
USER 10001:10001
CMD ["python", "-m", "taskflow_worker"]
