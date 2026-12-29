# La configuración va dentro de la imagen: así el arranque no depende de cómo comparte archivos cada equipo.
FROM rabbitmq:4.4.2-alpine@sha256:6b36488af8179e0b1abf9141d6997abfb01001e10942beca17944a019f3e398c
# Trae los parches de Alpine que la imagen oficial todavía no incluye.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache
COPY --chmod=0444 rabbitmq.conf /etc/rabbitmq/conf.d/20-taskflow.conf
USER 100:101
