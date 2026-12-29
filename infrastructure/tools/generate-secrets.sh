#!/bin/sh
# Crea las claves del sistema la primera vez y le da a cada servicio solo las suyas.
#
# Los originales quedan en /secrets/originals, un volumen que ningún otro servicio monta.
# Ejecutarlo otra vez no cambia una clave existente. Vuelve a escribir la copia de cada servicio y los hashes de
# RabbitMQ, que cambian porque llevan una sal nueva.
set -eu
umask 077

ORIGINALS=/secrets/originals

# Usuario de cada imagen (uid:gid). Cada archivo lo lee solo su dueño.
POSTGRES_USER_ID=70:70
RABBITMQ_USER_ID=100:101
API_USER_ID=1000:1000
WORKER_USER_ID=10001:10001
TOOLS_USER_ID=10002:10002
REPORTS_GROUP_ID=2000

log() {
  printf '{"level":"info","service":"secrets","message":"%s"}\n' "$1"
}

fail() {
  printf '{"level":"error","service":"secrets","message":"%s"}\n' "$1" >&2
  exit 1
}

# Escribe la clave completa o nada: una interrupción no deja un archivo a medias.
create_original() {
  file="$ORIGINALS/$1"
  if [ ! -s "$file" ]; then
    # Sin tubería: si openssl falla, el script se detiene aquí.
    secret=$(openssl rand -hex 32)
    [ "${#secret}" -eq 64 ] || fail "openssl returned a short secret: $1"
    printf '%s' "$secret" > "$file.new"
    mv "$file.new" "$file"
    log "secret created: $1"
  fi
}

# deliver <clave> <servicio> <nombre del archivo> <uid:gid>
deliver() {
  target="/secrets/$2/$3"
  cp "$ORIGINALS/$1" "$target.new"
  chown "$4" "$target.new"
  chmod 0400 "$target.new"
  mv -f "$target.new" "$target"
}

# RabbitMQ guarda base64(sal + sha256(sal + contraseña)), con una sal de 4 bytes.
rabbitmq_hash() {
  salt=$(openssl rand -hex 4)
  secret_hex=$(od -An -v -tx1 < "$ORIGINALS/$1" | tr -d ' \n')
  digest=$(printf '%s%s' "$salt" "$secret_hex" | xxd -r -p | openssl dgst -sha256 -r | cut -d ' ' -f 1)
  printf '%s%s' "$salt" "$digest" | xxd -r -p | base64 | tr -d '\n'
}

# A las definiciones solo van los hashes: con ese archivo nadie puede entrar.
create_rabbitmq_definitions() {
  target=/secrets/rabbitmq/definitions.json
  api_hash=$(rabbitmq_hash rabbitmq_api)
  worker_hash=$(rabbitmq_hash rabbitmq_worker)
  operator_hash=$(rabbitmq_hash rabbitmq_operator)
  for hash in "$api_hash" "$worker_hash" "$operator_hash"; do
    [ "${#hash}" -eq 48 ] || fail "could not hash the RabbitMQ secrets"
  done
  sed -e "s|[$]{API_HASH}|$api_hash|" -e "s|[$]{WORKER_HASH}|$worker_hash|" -e "s|[$]{OPERATOR_HASH}|$operator_hash|" \
    /templates/definitions.template.json > "$target.new"
  chown "$RABBITMQ_USER_ID" "$target.new"
  chmod 0400 "$target.new"
  mv -f "$target.new" "$target"
}

for name in postgres_admin postgres_migrations postgres_api postgres_worker \
  rabbitmq_api rabbitmq_worker rabbitmq_operator jwt_signing_key; do
  create_original "$name"
done

deliver postgres_admin postgres postgres_admin "$POSTGRES_USER_ID"
deliver postgres_admin tools postgres_admin "$TOOLS_USER_ID"
deliver postgres_migrations tools postgres_migrations "$TOOLS_USER_ID"
deliver postgres_api tools postgres_api "$TOOLS_USER_ID"
deliver postgres_worker tools postgres_worker "$TOOLS_USER_ID"
deliver postgres_api api postgres_password "$API_USER_ID"
deliver rabbitmq_api api rabbitmq_password "$API_USER_ID"
deliver jwt_signing_key api jwt_signing_key "$API_USER_ID"
deliver postgres_worker worker postgres_password "$WORKER_USER_ID"
deliver rabbitmq_worker worker rabbitmq_password "$WORKER_USER_ID"
# La tarea que mira los mensajes muertos corre con la imagen del worker, pero con su propia clave.
deliver rabbitmq_operator operator rabbitmq_password "$WORKER_USER_ID"
create_rabbitmq_definitions

for service in postgres rabbitmq api worker operator tools; do
  chmod 0755 "/secrets/$service"
done

# El worker escribe los reportes y la API solo los lee, mediante un grupo compartido.
# El 2 inicial (setgid) hace que cada archivo nuevo herede ese grupo.
chown "${WORKER_USER_ID%%:*}:$REPORTS_GROUP_ID" /reports
chmod 2750 /reports

log "secrets ready"
