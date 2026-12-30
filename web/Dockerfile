# Se construye desde la raíz del repositorio: docker compose build web
FROM node:24.24.0-alpine3.25@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build
WORKDIR /app
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY web/index.html web/vite.config.ts web/vite.preload-pages.ts ./
COPY web/public ./public
COPY web/src ./src
# Comprimir aquí, una sola vez y al máximo, le ahorra ese trabajo a Nginx en cada visita.
# Los permisos se abren porque Docker copia los del clon, y con umask 077 Nginx no podría leer nada.
RUN npm run build \
  && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' \) -exec gzip -9 -k {} + \
  && chmod -R a+rX dist

FROM nginx:1.30.9-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682
# hadolint ignore=DL3017
RUN apk upgrade --no-cache && rm -rf /usr/share/nginx/html /etc/nginx/conf.d /docker-entrypoint.d
COPY --chmod=0444 infrastructure/nginx/nginx.conf infrastructure/nginx/api-proxy.conf /etc/nginx/
COPY --from=build /app/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
# El arranque de la imagen edita la configuración. Aquí ya está lista y el contenedor es de solo lectura.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
