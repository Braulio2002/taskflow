# Se construye desde la raíz del repositorio: docker compose build api
FROM node:26.15.0-alpine3.25@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3 AS packages
WORKDIR /app
COPY api/package.json api/package-lock.json api/.npmrc ./

FROM packages AS production-packages
RUN npm ci --omit=dev --no-audit --no-fund

FROM packages AS build
RUN npm ci --no-audit --no-fund
COPY api/tsconfig.json api/tsconfig.build.json ./
COPY api/src ./src
RUN npm run build

FROM node:26.15.0-alpine3.25@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3
# Para ejecutar la API sobra todo lo que instala paquetes, y es lo que más vulnerabilidades junta.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  && rm -rf /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production
WORKDIR /app
# Con permisos propios: Docker copia los del clon, y con umask 077 Node no podría leerlo.
COPY --from=production-packages --chmod=0444 /app/package.json ./
COPY --from=production-packages /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Un volumen nuevo copia este dueño: sin él, no se podría anotar un borrado.
RUN mkdir -m 0750 /deletions && chown 1000:1000 /deletions
USER 1000:1000
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist/main.js"]
