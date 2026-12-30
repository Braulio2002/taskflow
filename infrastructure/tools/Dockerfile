# Imagen de las tareas puntuales: crear claves, migrar, respaldar y restaurar.
FROM ghcr.io/amacneil/dbmate:2.39.0@sha256:cf738768465232029c7f74bf0512f8e7d3a50e074ee59dcdc36843b5916b46a4 AS dbmate

FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
# Sin versiones exactas: Alpine retira las anteriores y la imagen dejaría de construirse.
# hadolint ignore=DL3017,DL3018
RUN apk upgrade --no-cache && apk add --no-cache age openssl postgresql18-client
COPY --from=dbmate /usr/local/bin/dbmate /usr/local/bin/dbmate
COPY infrastructure/tools/*.sh /tools/
COPY infrastructure/postgres/roles.sql /tools/roles.sql
COPY infrastructure/rabbitmq/definitions.template.json /templates/definitions.template.json
COPY database /database
# Un clon hecho con permisos cerrados (umask 077) los trae hasta aquí, y las migraciones no corren como root.
# Un volumen nuevo copia el dueño de /backups: sin él, los respaldos no podrían escribirse.
RUN chmod -R a+rX /tools /templates /database && chmod 0555 /tools/*.sh \
  && mkdir -m 0750 /backups && chown 10002:10002 /backups
USER 10002:10002
ENTRYPOINT ["/bin/sh"]
