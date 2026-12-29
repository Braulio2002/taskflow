FROM postgres:18.7-alpine3.24@sha256:35e905948140421ac0f2eb620a4c387d3d9de12d20e6654f14917dbd2851e0df
# Trae los parches de Alpine que la imagen oficial todavía no incluye.
# Se quita gosu: solo sirve para dejar de ser root, y aquí nunca se arranca como root.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache && rm /usr/local/bin/gosu
USER 70:70
