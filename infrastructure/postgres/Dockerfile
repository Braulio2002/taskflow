FROM postgres:19.0-alpine3.24@sha256:aa5f1dbf672ed8bedc75f350272ce9614808adb0891aeed17ddcc7178b210cb4
# Trae los parches de Alpine que la imagen oficial todavía no incluye.
# Se quita gosu: solo sirve para dejar de ser root, y aquí nunca se arranca como root.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache && rm /usr/local/bin/gosu
USER 70:70
