#!/bin/sh
# Docker Compose con los archivos y los ajustes de este servidor. Lo usan systemd y quien administra.
# Sin las atestaciones, construir lo mismo da la misma imagen. Con ellas cambia cada vez, y Compose crearía de nuevo
# todos los contenedores, también los de PostgreSQL y RabbitMQ, solo por cambiar un ajuste.
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
exec docker compose --project-directory /opt/taskflow --env-file /etc/taskflow/server.env \
  --file /opt/taskflow/docker-compose.yml --file /opt/taskflow/infrastructure/linux/docker-compose.server.yml "$@"
