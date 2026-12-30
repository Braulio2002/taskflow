#!/usr/bin/env bash
# Prueba infrastructure/linux en un contenedor de Ubuntu 24.04: dos ejecuciones seguidas, --dry-run, dueños y permisos,
# sudo, Nginx, las unidades, la limpieza y qué pide al actualizar. Después levanta una copia de TaskFlow como en un
# servidor y entra por HTTPS desde dos equipos. No prueba el arranque con systemd ni certbot.
# Uso: bash tests/infrastructure/linux.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh

UBUNTU=ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
ALPINE=alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
SERVER=taskflow-linux-server-$$
NETWORK=taskflow-linux-clients-$$
CLIENTS=(taskflow-linux-ana-$$ taskflow-linux-beto-$$)
export COMPOSE_PROJECT_NAME=taskflow-linux TASKFLOW_PORT=8094 TASKFLOW_PUBLIC_URL=https://taskflow.test
STACK=(docker compose --file docker-compose.yml --file infrastructure/linux/docker-compose.server.yml)

# Solo borra lo que creó esta prueba.
# shellcheck disable=SC2329 # la llama «trap»
remove_everything() {
  docker rm --force "$SERVER" "${CLIENTS[@]}" > /dev/null 2>&1
  "${STACK[@]}" --profile tasks down --volumes > /dev/null 2>&1
  docker network rm "$NETWORK" > /dev/null 2>&1
}
trap 'set +e; remove_everything' EXIT

# on_server <orden>: la ejecuta como root en el Ubuntu de la prueba
on_server() { docker exec "$SERVER" bash -euo pipefail -c "$1" 2>&1; }
prepare() { on_server "bash /root/taskflow/infrastructure/linux/prepare-server.sh $*"; }
# must_prepare: prepara el servidor sin decir nada, salvo que falle
must_prepare() {
  local output
  output=$(prepare) || { printf '%s\n' "$output"; return 1; }
}
# allowed <orden...>: dice si terminó bien
allowed() { if "$@" > /dev/null 2>&1; then echo yes; else echo no; fi; }
last_line_of() { grep -E 'changes (made|would be made)' <<< "$1"; }
# Huella de todo el disco: nombres, permisos, dueños, tamaños y horas de cambio.
disk() { on_server "find / -xdev ! -path '/tmp*' -printf '%p %m %u:%g %s %T@\n' | sort | sha256sum"; }

# En la red del equipo, como el Nginx de un servidor: llega a la web desde la puerta de enlace de «edge».
docker run --detach --name "$SERVER" --network host "$UBUNTU" sleep infinity > /dev/null
tar --exclude=node_modules --exclude=dist --exclude=.venv --exclude=coverage --exclude=__pycache__ \
  --exclude='.*_cache' -cf - docker-compose.yml .dockerignore api worker web contracts database infrastructure |
  docker exec --interactive "$SERVER" bash -c 'mkdir /root/taskflow && tar -xf - -C /root/taskflow'
# Un servidor real ya trae systemd. curl es solo para la prueba.
on_server 'apt-get update -qq && apt-get install -y -qq --no-install-recommends systemd curl > /dev/null'

before=$(disk)
output=$(prepare --dry-run)
expect_error "--dry-run says what it would do" "would install packages: nginx openssl sudo docker.io" "$output"
expect_equal "--dry-run changes nothing on the disk" "$before" "$(disk)"

output=$(prepare)
expect_error "the first run prepares the server" "create user taskflow (10002)" "$output"
before=$(disk)
output=$(prepare)
expect_equal "the second run changes nothing" "0 changes made." "$(last_line_of "$output")"
expect_equal "and the disk is exactly the same" "$before" "$(disk)"
expect_equal "--dry-run agrees" "0 changes would be made. Nothing was changed." \
  "$(last_line_of "$(prepare --dry-run)")"

expect_equal "the service user has no shell" "taskflow:x:10002:10002::/var/lib/taskflow:/usr/sbin/nologin" \
  "$(on_server 'getent passwd taskflow')"
expect_equal "and no password" "L" "$(on_server "passwd --status taskflow | cut -d ' ' -f 2")"
expect_equal "each folder and file has its owner and permissions" "/opt/taskflow root:root 755
/etc/taskflow root:root 755
/etc/taskflow/server.env root:root 640
/etc/taskflow/tls root:root 700
/etc/taskflow/tls/selfsigned.key root:root 600
/var/lib/taskflow root:root 755
/var/lib/taskflow/backups taskflow:taskflow 750
/etc/sudoers.d/taskflow root:root 440
/usr/local/sbin/taskflow-compose root:root 755" "$(on_server 'stat -c "%n %U:%G %a" /opt/taskflow /etc/taskflow \
  /etc/taskflow/server.env /etc/taskflow/tls /etc/taskflow/tls/selfsigned.key /var/lib/taskflow \
  /var/lib/taskflow/backups /etc/sudoers.d/taskflow /usr/local/sbin/taskflow-compose')"
expect_equal "only root can write what root runs" "" "$(on_server 'find /opt/taskflow /usr/local/lib/taskflow \
  /usr/local/sbin/taskflow-compose /etc/systemd/system/taskflow* /etc/sudoers.d/taskflow \
  /etc/nginx/sites-available/taskflow ! -type l \( ! -user root -o -perm /022 \)')"
expect_equal "nobody is in the docker group" "" "$(on_server "getent group docker | cut -d ':' -f 4")"

expect_error "visudo accepts the whole configuration" "/etc/sudoers.d/taskflow: parsed OK" "$(on_server 'visudo -c')"
on_server 'useradd --create-home --groups taskflow-operators maria'
may() { allowed on_server "sudo -l -U maria $1"; }
expect_equal "an operator can restart the service and read its logs" "yes yes" \
  "$(may '/usr/bin/systemctl restart taskflow.service') $(may '/usr/local/sbin/taskflow-compose logs --tail 500')"
expect_equal "an operator can check the service and its backups as docs/operations.md says" "yes yes yes" \
  "$(may '/usr/bin/systemctl status taskflow.service --no-pager') $(may '/usr/local/sbin/taskflow-compose ps') \
$(may '/usr/bin/systemctl status taskflow-backup.service taskflow-cleanup.service --no-pager')"
expect_equal "and nothing else" "no no no" "$(may '/usr/bin/systemctl stop taskflow.service') \
$(may '/usr/local/sbin/taskflow-compose exec api sh') $(may /bin/bash)"

expect_equal "nginx accepts its configuration" "yes" "$(allowed on_server 'nginx -t')"
for unit in taskflow.service taskflow-backup.service taskflow-backup.timer taskflow-cleanup.service \
  taskflow-cleanup.timer; do
  expect_equal "systemd accepts $unit" "" "$(on_server "systemd-analyze verify /etc/systemd/system/$unit")"
done

# backups <días de antigüedad...>: crea respaldos vacíos con esa edad, el primero es el más antiguo
backups() {
  local days number=0
  on_server 'rm -f /var/lib/taskflow/backups/*'
  for days in "$@"; do
    number=$((number + 1))
    on_server "touch -d '$days days ago' /var/lib/taskflow/backups/taskflow-api-$number.dump.age"
  done
}
clean() {
  on_server 'cd /var/lib/taskflow && runuser -u taskflow -- /usr/local/lib/taskflow/clean-backups.sh backups'
}
# cleaned: si la limpieza terminó bien, y qué respaldos quedaron
cleaned() { printf '%s %s' "$(allowed clean)" "$(on_server 'ls /var/lib/taskflow/backups')"; }
backups 40 35 0
expect_equal "the cleanup deletes what is older than 30 days" "yes taskflow-api-3.dump.age" "$(cleaned)"
backups 60 50
expect_equal "it always keeps the newest backup, and fails because that one is old" "no taskflow-api-2.dump.age" \
  "$(cleaned)"
backups 3
expect_error "with no backup for three days, it says so" "there is no backup from the last 24 hours" \
  "$(clean || true)" # tiene que fallar
backups
expect_equal "and it fails when there has never been one" "no " "$(cleaned)"

on_server 'chmod 666 /opt/taskflow/docker-compose.yml'
expect_equal "a change made by hand is undone" "1 changes made. 644" \
  "$(last_line_of "$(prepare)") $(on_server 'stat -c %a /opt/taskflow/docker-compose.yml')"
expect_error "--domain asks Let's Encrypt for a certificate" "would request a certificate for taskflow.example.com" \
  "$(prepare --dry-run --domain taskflow.example.com)"

# Desde aquí, como en un servidor en marcha: Nginx atiende, y linux-orders.sh responde por systemctl y por docker.
# Con su propio rango, para que Docker no le dé el de la red «edge», que se crea después.
docker network create --subnet 172.30.251.0/24 "$NETWORK" > /dev/null
gateway=$(docker network inspect --format '{{(index .IPAM.Config 0).Gateway}}' "$NETWORK")
# Algunos equipos de GitHub ya tienen algo en 127.0.0.2:443 (actions/runner-images#15496), y con eso no se puede abrir
# el puerto en todas las direcciones. Solo en esta prueba, Nginx atiende en las dos que se usan aquí.
on_server "sed -i 's/^  listen 443 \(.*\)/  listen 127.0.0.1:443 \1\n  listen $gateway:443 \1/' \
  /root/taskflow/infrastructure/linux/files/nginx-site.conf"
must_prepare
on_server 'nginx && mkdir -p /run/systemd/system'
docker exec --interactive "$SERVER" sh -c 'cat > /usr/local/bin/systemctl && chmod 755 /usr/local/bin/systemctl &&
  cp /usr/local/bin/systemctl /usr/local/bin/docker' < tests/infrastructure/linux-orders.sh
BUILD='docker compose --file /opt/taskflow.new/docker-compose.yml build --quiet'
APPLY='systemctl reload-or-restart taskflow.service'
RELOAD_NGINX='systemctl reload nginx.service'
# orders: prepara otra vez. Dice con qué error terminó, si lo hubo, y qué pidió a systemd y a Docker
orders() {
  on_server ': > /tmp/orders'
  prepare | grep '^error:' || true # sin errores, grep no encuentra nada
  on_server 'cat /tmp/orders'
}
new_version() { on_server "echo '# $1' >> /root/taskflow/docker-compose.yml"; }
fail_at() { on_server "echo '$1' > /tmp/failing"; }

expect_equal "the version is applied to the running service" "$APPLY" "$(orders)"
expect_equal "only once" "" "$(orders)"
# La copia de la prueba usa su propio puerto, y el Nginx preparado pasa a él.
on_server 'sed -i "s/^TASKFLOW_PORT=.*/TASKFLOW_PORT=8094/" /etc/taskflow/server.env'
expect_error "--dry-run says that a new port has to be applied" \
  "would apply this version and its settings to taskflow.service" "$(prepare --dry-run)"
expect_equal "a new port reaches nginx and the service" "$RELOAD_NGINX
$APPLY" "$(orders)"

on_server 'sed -i "s/^TASKFLOW_PORT=.*/TASKFLOW_PORT=8095/" /etc/taskflow/server.env'
fail_at "$APPLY"
expect_error "a setting can fail when it is applied" "could not apply this version" "$(orders)"
fail_at nothing
on_server 'sed -i "s/^TASKFLOW_PORT=.*/TASKFLOW_PORT=8094/" /etc/taskflow/server.env'
expect_equal "and undoing it applies the previous one again" "$RELOAD_NGINX
$APPLY" "$(orders)"

new_version first
fail_at "$BUILD"
expect_equal "a version that cannot be built stops nothing" \
  "error: the new version could not be built, and the previous one was kept
$BUILD" "$(orders)"
expect_equal "and the folder still has the previous one" "/opt/taskflow 0" \
  "$(on_server 'ls -d /opt/taskflow*') $(on_server 'grep -c "^# first" /opt/taskflow/docker-compose.yml || true')"
fail_at "$APPLY"
expect_equal "a version can be copied and fail when it is applied" \
  "error: taskflow.service could not apply this version: see journalctl -u taskflow.service
$BUILD
$APPLY" "$(orders)"
fail_at nothing
expect_equal "and the next run applies it, although there is nothing to copy" "$APPLY" "$(orders)"
on_server 'echo "# by hand" >> /opt/taskflow/docker-compose.yml'
expect_equal "a folder edited by hand is copied and applied again" "$BUILD
$APPLY" "$(orders)"

long_name=taskflow-production.us-central1-a.c.a-project-with-a-long-name.internal
on_server "printf '#!/bin/sh\necho %s\n' $long_name > /usr/local/bin/hostname && chmod 755 /usr/local/bin/hostname &&
  rm /etc/taskflow/tls/selfsigned.crt"
prepare > /dev/null || true # si falla, lo dice la comprobación
expect_equal "a server whose name has more than 64 letters gets its certificate" "DNS:$long_name, DNS:localhost" \
  "$(on_server 'openssl x509 -noout -ext subjectAltName -in /etc/taskflow/tls/selfsigned.crt | sed -n "2s/^ *//p"')"
on_server 'rm /usr/local/bin/hostname'

# Un dominio que no llegó a tener su certificado, por ejemplo porque certbot falló.
on_server 'sed -i "s/^TASKFLOW_DOMAIN=.*/TASKFLOW_DOMAIN=taskflow.example.com/" /etc/taskflow/server.env'
expect_error "a domain without its certificate keeps the warning" "the certificate is self-signed" "$(prepare)"
on_server 'sed -i "s/^TASKFLOW_DOMAIN=.*/TASKFLOW_DOMAIN=/" /etc/taskflow/server.env'
must_prepare

# Un certificado que vence mañana, y que Nginx ya tiene cargado.
on_server 'cd /etc/taskflow/tls && openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
  -subj /CN=old -keyout selfsigned.key -out selfsigned.crt 2> /dev/null && nginx -s reload' > /dev/null
expect_equal "a certificate about to expire is renewed, and nginx is asked to load it" "$RELOAD_NGINX" "$(orders)"
renewed=$(on_server 'openssl x509 -noout -fingerprint -in /etc/taskflow/tls/selfsigned.crt')
for _ in {1..10}; do
  served=$(on_server 'openssl s_client -connect 127.0.0.1:443 < /dev/null 2> /dev/null | openssl x509 -noout -fingerprint')
  [[ "$served" != "$renewed" ]] || break
  sleep 1 # al recargar, Nginx cambia de procesos
done
expect_equal "and it serves the new one" "$renewed" "$served"

# La web se construye siempre, para probar la configuración de Nginx de ahora. Las demás imágenes, solo si faltan.
"${STACK[@]}" build --quiet web > /dev/null
"${STACK[@]}" up --detach --wait web > /dev/null 2>&1

host=$(on_server 'hostname -f')
for client in "${CLIENTS[@]}"; do
  docker run --detach --name "$client" --network "$NETWORK" "$ALPINE" sleep infinity > /dev/null
  docker exec "$client" apk add --quiet --no-cache curl
  on_server 'cat /etc/taskflow/tls/selfsigned.crt' |
    docker exec --interactive "$client" sh -c 'cat > /tmp/server.crt'
done

# from <cliente> <ruta> [opciones de curl]: pide por HTTPS, comprobando el certificado. Imprime cabeceras y código.
from() {
  local client=$1 path=$2
  shift 2
  docker exec "$client" curl --silent --max-time 15 --cacert /tmp/server.crt --resolve "$host:443:$gateway" \
    --resolve "$host:80:$gateway" --dump-header - --output /dev/null --write-out 'code %{http_code}\n' \
    "$@" "https://$host$path" | tr -d '\r'
}
ana=${CLIENTS[0]}
beto=${CLIENTS[1]}
json=(--header 'Content-Type: application/json' --data)
# lines <patrón> <texto>: cuántas líneas lo cumplen, sin importar mayúsculas
lines() { grep -ciE "$1" <<< "$2" || true; } # grep termina con error cuando la cuenta es cero

page=$(from "$ana" /)
expect_equal "the web answers through the proxy, with a certificate that curl verifies" "1" \
  "$(lines '^code 200$' "$page")"
expect_equal "HSTS comes from the proxy, and each other header only once" "1 1 1 1" \
  "$(lines '^strict-transport-security:' "$page") $(lines '^content-security-policy:' "$page") \
$(lines '^x-frame-options:' "$page") $(lines '^server: nginx$' "$page")"
answer=$(from "$ana" /api/v1/users "${json[@]}" \
  '{"name":"Ana","email":"ana@example.com","password":"una-clave-de-prueba-larga"}')
expect_equal "an account is created over HTTPS, and its cookie is Secure" "1 1" \
  "$(lines '^code 201$' "$answer") $(lines '^set-cookie:.*secure' "$answer")"
expect_equal "http is redirected to https" "301 https://$host/sign-in" "$(docker exec "$ana" curl --silent \
  --max-time 15 --resolve "$host:80:$gateway" --output /dev/null --write-out '%{http_code} %{redirect_url}' \
  "http://$host/sign-in")"
handshake() {
  on_server "openssl s_client -connect 127.0.0.1:443 -cipher 'DEFAULT@SECLEVEL=0' $1 < /dev/null || true" # debe fallar
}
expect_error "TLS 1.1 is refused" "alert protocol version" "$(handshake -tls1_1)"
expect_error "TLS 1.2 is accepted" "Protocol  : TLSv1.2" "$(handshake -tls1_2)"
expect_equal "the application cannot be reached without the proxy" "no" \
  "$(allowed docker exec "$ana" curl --silent --max-time 5 "http://$gateway:$TASKFLOW_PORT/")"

# Cada intento dice venir de otra dirección. Si se le creyera, el sexto pasaría.
stranger='{"email":"nadie@example.com","password":"una-clave-equivocada"}'
codes=""
for attempt in 1 2 3 4 5 6; do
  answer=$(from "$ana" /api/v1/sessions "${json[@]}" "$stranger" --header "X-Forwarded-For: 203.0.113.$attempt")
  codes="$codes$(sed -n 's/^code //p' <<< "$answer") "
done
expect_equal "FR-03 an invented address does not give more attempts" "401 401 401 401 401 429 " "$codes"
expect_equal "FR-03 another person with their own address has their own attempts" "code 401" \
  "$(from "$beto" /api/v1/sessions "${json[@]}" "$stranger" | tail -n 1)"

from "$ana" '/api/v1/nothing?search=private-marker' > /dev/null
log=$(on_server 'cat /var/log/nginx/taskflow.log')
expect_equal "the proxy log has the request, without what was searched" "1 0" \
  "$(lines '"path":"/api/v1/nothing"' "$log") $(lines 'private-marker' "$log")"

# Lo mismo que pide la unidad al recargar, con una web que no se puede construir.
read -ra reload < <(sed -n 's/^ExecReload=[^ ]* //p' infrastructure/linux/files/taskflow.service)
running() { docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$COMPOSE_PROJECT_NAME-web"; }
before=$(running)
if output=$("${STACK[@]}" --file - "${reload[@]}" --no-deps web 2>&1 \
  <<< 'services: { web: { build: { dockerfile: missing.Dockerfile } } }'); then
  output="the reload did not fail"
fi
expect_error "a reload that cannot build fails" "missing.Dockerfile" "$output"
expect_equal "and the web that was running keeps answering" "$before code 200" \
  "$(running) $(from "$ana" / | tail -n 1)"

if ((failures > 0)); then
  printf '\n%s checks failed\n' "$failures"
  exit 1
fi
printf '\nAll good\n'
