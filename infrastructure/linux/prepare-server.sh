#!/usr/bin/env bash
# Prepara un Ubuntu 24.04 para atender TaskFlow. Se puede ejecutar las veces que haga falta: la segunda no cambia nada.
# También es la forma de actualizarlo: trae la versión nueva del repositorio y vuelve a ejecutarlo.
# Uso: sudo bash infrastructure/linux/prepare-server.sh [--dry-run] [--domain <dominio>]
#   --dry-run  dice qué haría, sin cambiar nada
#   --domain   pide un certificado a Let's Encrypt, y al hacerlo acepta sus condiciones de uso.
#              Sin dominio queda un certificado propio, que el navegador no reconoce.
set -euo pipefail
umask 022

SOURCE=$(cd "$(dirname "$0")/../.." && pwd)
FILES=$SOURCE/infrastructure/linux/files
APP=/opt/taskflow
CONFIG=/etc/taskflow
DATA=/var/lib/taskflow
# La huella de la última versión que se aplicó bien.
DEPLOYED=$DATA/deployed
SITE=/etc/nginx/sites-available/taskflow
# El mismo número que el usuario de la imagen de herramientas: así los respaldos son de taskflow en el equipo.
SERVICE_UID=10002
UNITS=(taskflow.service taskflow-backup.service taskflow-backup.timer taskflow-cleanup.service taskflow-cleanup.timer)
ENABLED=(docker.service nginx.service taskflow.service taskflow-backup.timer taskflow-cleanup.timer)
# Lo que se copia a /opt/taskflow, y lo que nunca se copia.
SOURCES=(docker-compose.yml .dockerignore api worker web contracts database infrastructure)
SKIPPED=(node_modules dist .venv __pycache__ coverage .coverage .pytest_cache .mypy_cache .ruff_cache .hypothesis
  .import_linter_cache mutants .stryker-tmp playwright-report test-results '.env*' '*.pem' '*.key')
EXCLUDED=("${SKIPPED[@]/#/--exclude=}")
DOMAIN=""

# shellcheck source=infrastructure/linux/server-state.sh
. "$SOURCE/infrastructure/linux/server-state.sh"

read_arguments() {
  while (($# > 0)); do
    case "$1" in
      --dry-run) DRY_RUN=true ;;
      --domain)
        DOMAIN=${2:-}
        shift
        [[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || fail "--domain needs a domain name"
        ;;
      *) fail "unknown option: $1 (use --dry-run or --domain <domain>)" ;;
    esac
    shift
  done
}

check_system() {
  ((EUID == 0)) || fail "run it as root: sudo bash $0"
  grep -qx 'VERSION_ID="24.04"' /etc/os-release || fail "this script is for Ubuntu 24.04"
}

systemd_running() { [[ -d /run/systemd/system ]]; }
is_running() { systemd_running && systemctl is-active --quiet "$1"; }

is_installed() { [[ "$(dpkg-query --show --showformat='${db:Status-Status}' "$1" 2> /dev/null)" == installed ]]; }

install_packages() {
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install --yes -qq --no-install-recommends "$@" > /dev/null
}

# Si Docker ya está instalado desde otro origen, se respeta.
ensure_packages() {
  local missing=() package
  local wanted=(nginx openssl sudo)
  command -v docker > /dev/null || wanted+=(docker.io)
  docker compose version > /dev/null 2>&1 || wanted+=(docker-compose-v2)
  docker buildx version > /dev/null 2>&1 || wanted+=(docker-buildx)
  [[ -z "$DOMAIN" ]] || wanted+=(certbot)
  for package in "${wanted[@]}"; do
    is_installed "$package" || missing+=("$package")
  done
  ((${#missing[@]} == 0)) || change "install packages: ${missing[*]}" install_packages "${missing[@]}"
}

# taskflow no tiene contraseña ni consola: solo es el dueño de los datos.
ensure_accounts() {
  getent group taskflow > /dev/null ||
    change "create group taskflow ($SERVICE_UID)" groupadd --system --gid "$SERVICE_UID" taskflow
  getent passwd taskflow > /dev/null ||
    change "create user taskflow ($SERVICE_UID), without password or shell" useradd --system --uid "$SERVICE_UID" \
      --gid taskflow --no-create-home --home-dir "$DATA" --shell /usr/sbin/nologin taskflow
  if getent passwd taskflow > /dev/null; then
    [[ "$(id -u taskflow)" == "$SERVICE_UID" ]] || fail "user taskflow exists and its id is not $SERVICE_UID"
  fi
  getent group taskflow-operators > /dev/null ||
    change "create group taskflow-operators" groupadd --system taskflow-operators
  local members=""
  if getent group docker > /dev/null; then members=$(getent group docker | cut -d ':' -f 4); fi
  [[ -z "$members" ]] ||
    printf 'warning: these users are in the docker group, which is the same as root: %s\n' "$members" >&2
}

# Todo es de root y nadie más puede escribirlo, salvo la carpeta de respaldos.
ensure_folders() {
  ensure_folder "$APP" root:root 755                        # el código que se construye y se ejecuta
  ensure_folder "$CONFIG" root:root 755                     # ajustes del servidor
  ensure_folder "$CONFIG/tls" root:root 700                 # la clave del certificado propio
  ensure_folder "$DATA" root:root 755                       # la huella de lo aplicado y la carpeta siguiente
  ensure_folder "$DATA/backups" taskflow:taskflow 750       # datos: los escribe el respaldo y los borra la limpieza
  ensure_folder /usr/local/lib/taskflow root:root 755       # el script de limpieza
  ensure_folder /var/www/letsencrypt root:root 755          # las respuestas a Let's Encrypt
}

app_is_current() {
  local item
  for item in "${SOURCES[@]}"; do
    diff --recursive --brief "${EXCLUDED[@]}" "$SOURCE/$item" "$APP/$item" > /dev/null 2>&1 || return 1
  done
  [[ -z "$(find "$APP" ! -type l \( ! -user root -o -perm /022 \) -print -quit)" ]]
}

# La copia se arma al lado y reemplaza a la anterior al final, para que nunca quede a medias. Con TaskFlow en marcha,
# antes se construye: si falla, la versión anterior sigue atendiendo y sigue siendo la que arranca con el equipo.
copy_app() {
  rm -rf "$APP.new"
  mkdir "$APP.new"
  tar -C "$SOURCE" "${EXCLUDED[@]}" -cf - "${SOURCES[@]}" | tar -C "$APP.new" -xf -
  chown -R root:root "$APP.new"
  chmod -R u=rwX,go=rX "$APP.new"
  if is_running taskflow.service && ! docker compose --file "$APP.new/docker-compose.yml" build --quiet; then
    rm -rf "$APP.new"
    fail "the new version could not be built, and the previous one was kept"
  fi
  # Si alguien editó la carpeta a mano, lo que está en marcha no es lo que dice la huella: se aplica otra vez.
  rm -f "$DEPLOYED"
  rm -rf "$APP"
  mv "$APP.new" "$APP"
}

ensure_app() {
  [[ "$SOURCE" != "$APP" ]] || return 0
  app_is_current || change "copy the application to $APP (root)" copy_app
}

# server.env se crea una vez. Después solo cambia el dominio, y solo si se pide otro.
ensure_settings() {
  local content host
  if [[ -f "$CONFIG/server.env" ]]; then
    content=$(< "$CONFIG/server.env")
  else
    host=$(hostname -f 2> /dev/null || hostname)
    content=$(< "$FILES/settings.template")
    content=${content//@HOST@/$host}
  fi
  if [[ -n "$DOMAIN" ]]; then
    content=$(sed -e "s|^TASKFLOW_DOMAIN=.*|TASKFLOW_DOMAIN=$DOMAIN|" \
      -e "s|^TASKFLOW_PUBLIC_URL=.*|TASKFLOW_PUBLIC_URL=https://$DOMAIN|" <<< "$content")
  fi
  ensure_file "$CONFIG/server.env" 640 "$content"
  SETTINGS=$content
}

# Nginx lee la configuración y el certificado solo al arrancar y al recargar.
reload_nginx() { if is_running nginx.service; then systemctl reload nginx.service; fi; }

# El nombre del equipo va solo en subjectAltName, que es lo que miran los navegadores. El nombre común no admite más
# de 64 caracteres, y en algunas nubes el del equipo es más largo.
create_certificate() {
  local host output
  host=$(hostname -f 2> /dev/null || hostname)
  output=$(openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 397 -subj /CN=TaskFlow \
    -addext "subjectAltName=DNS:$host,DNS:localhost" \
    -keyout "$CONFIG/tls/selfsigned.key" -out "$CONFIG/tls/selfsigned.crt" 2>&1) ||
    fail "could not create the certificate: $output"
  chmod 0600 "$CONFIG/tls/selfsigned.key"
  reload_nginx
}

# Se renueva cuando le quedan menos de 30 días.
ensure_certificate() {
  openssl x509 -checkend 2592000 -noout -in "$CONFIG/tls/selfsigned.crt" > /dev/null 2>&1 ||
    change "create a self-signed certificate in $CONFIG/tls" create_certificate
}

# Si Nginx no acepta la configuración nueva, vuelve la anterior.
apply_site() {
  local previous=""
  [[ ! -f "$SITE" ]] || previous=$(< "$SITE")
  write_file "$SITE" 0644 "$1"
  ln -sfn "$SITE" /etc/nginx/sites-enabled/taskflow
  rm -f /etc/nginx/sites-enabled/default
  if ! nginx -t -q; then
    if [[ -n "$previous" ]]; then
      write_file "$SITE" 0644 "$previous"
    else
      rm -f "$SITE" /etc/nginx/sites-enabled/taskflow
    fi
    fail "nginx rejected the new configuration, and the previous one was kept"
  fi
  reload_nginx
}

ensure_site() {
  local content domain certificate key
  domain=$(setting "$SETTINGS" TASKFLOW_DOMAIN)
  certificate=$CONFIG/tls/selfsigned.crt
  key=$CONFIG/tls/selfsigned.key
  if [[ -n "$domain" && -f "/etc/letsencrypt/live/$domain/fullchain.pem" ]]; then
    certificate=/etc/letsencrypt/live/$domain/fullchain.pem
    key=/etc/letsencrypt/live/$domain/privkey.pem
  fi
  content=$(< "$FILES/nginx-site.conf")
  content=${content//@PORT@/$(setting "$SETTINGS" TASKFLOW_PORT)}
  content=${content//@SERVER_NAME@/${domain:-_}}
  content=${content//@REDIRECT_HOST@/${domain:-\$host}}
  content=${content//@CERTIFICATE@/$certificate}
  content=${content//@CERTIFICATE_KEY@/$key}
  if has_state "$SITE" root:root 644 && [[ "$(< "$SITE")" == "$content" ]] &&
    [[ -L /etc/nginx/sites-enabled/taskflow && ! -e /etc/nginx/sites-enabled/default ]]; then
    return
  fi
  change "configure nginx in $SITE" apply_site "$content"
}

# certbot responde al reto por el Nginx que ya está en marcha, y su temporizador renueva el certificado.
ensure_domain_certificate() {
  [[ -n "$DOMAIN" && ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]] || return 0
  systemd_running || [[ "$DRY_RUN" == true ]] || fail "a domain certificate needs the server running with systemd"
  systemd_running && [[ "$DRY_RUN" == false ]] && systemctl start nginx
  change "request a certificate for $DOMAIN to Let's Encrypt" certbot certonly --webroot \
    --webroot-path /var/www/letsencrypt --domain "$DOMAIN" --non-interactive --agree-tos \
    --register-unsafely-without-email --deploy-hook 'systemctl reload nginx'
  [[ "$DRY_RUN" == true ]] || ensure_site
}

ensure_units_and_scripts() {
  local unit before
  ensure_file /usr/local/sbin/taskflow-compose 755 "$(< "$FILES/taskflow-compose.sh")"
  ensure_file /usr/local/lib/taskflow/clean-backups.sh 755 "$(< "$FILES/clean-backups.sh")"
  before=$CHANGES
  for unit in "${UNITS[@]}"; do
    ensure_file "/etc/systemd/system/$unit" 644 "$(< "$FILES/$unit")"
  done
  if ((CHANGES > before)) && [[ "$DRY_RUN" == false ]] && systemd_running; then systemctl daemon-reload; fi
}

# Un sudoers mal escrito deja al equipo sin sudo: se valida antes de ponerlo en su sitio.
apply_sudoers() {
  visudo -c -q -f "$FILES/sudoers" || fail "the sudoers file is not valid"
  write_file /etc/sudoers.d/taskflow 0440 "$(< "$FILES/sudoers")"
}

ensure_sudoers() {
  if has_state /etc/sudoers.d/taskflow root:root 440 &&
    [[ "$(< /etc/sudoers.d/taskflow)" == "$(< "$FILES/sudoers")" ]]; then
    return
  fi
  change "write /etc/sudoers.d/taskflow (root:root 440)" apply_sudoers
}

# La huella de lo que tiene que quedar en marcha: los archivos de la aplicación y los ajustes.
fingerprint() {
  { tar -C "$SOURCE" "${EXCLUDED[@]}" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    --mode=u=rwX,go=rX -cf - "${SOURCES[@]}" && printf '%s' "$SETTINGS"; } | sha256sum | cut -d ' ' -f 1
}

# apply_version <huella>: la anota solo si TaskFlow quedó en marcha con ella. La anterior se borra antes: si esta
# falla, lo que quedó en marcha ya no es la anterior, y al deshacer el cambio hay que aplicarla otra vez.
apply_version() {
  rm -f "$DEPLOYED"
  systemctl reload-or-restart taskflow.service ||
    fail "taskflow.service could not apply this version: see journalctl -u taskflow.service"
  write_file "$DEPLOYED" 0644 "$1"
}

# Se decide por la huella anotada y no por lo que cambió en esta ejecución: así se aplica también un ajuste cambiado
# a mano en server.env, y una versión que se copió antes de que la ejecución anterior se cortara.
ensure_version() {
  local wanted
  wanted=$(fingerprint)
  if is_running taskflow.service && [[ -f "$DEPLOYED" && "$(< "$DEPLOYED")" == "$wanted" ]]; then return; fi
  change "apply this version and its settings to taskflow.service" apply_version "$wanted"
}

ensure_services() {
  local unit
  for unit in "${ENABLED[@]}"; do
    systemctl is-enabled --quiet "$unit" 2> /dev/null ||
      change "enable $unit at boot" systemctl enable --quiet "$unit"
  done
  if ! systemd_running; then
    printf 'note: systemd is not running here, so nothing was started\n'
    return
  fi
  for unit in "${ENABLED[@]}"; do
    if [[ "$unit" == taskflow.service ]]; then
      ensure_version
    else
      is_running "$unit" || change "start $unit" systemctl start "$unit"
    fi
  done
}

report() {
  local domain
  if [[ "$DRY_RUN" == true ]]; then
    printf '\n%s changes would be made. Nothing was changed.\n' "$CHANGES"
    return
  fi
  printf '\n%s changes made.\n' "$CHANGES"
  [[ -n "$(setting "$SETTINGS" TASKFLOW_BACKUP_RECIPIENT)" ]] ||
    printf 'warning: no backups until TASKFLOW_BACKUP_RECIPIENT is set in %s/server.env\n' "$CONFIG"
  domain=$(setting "$SETTINGS" TASKFLOW_DOMAIN)
  [[ -n "$domain" && -f "/etc/letsencrypt/live/$domain/fullchain.pem" ]] ||
    printf 'warning: the certificate is self-signed and browsers will not trust it. Use --domain\n'
}

main() {
  read_arguments "$@"
  check_system
  ensure_packages
  ensure_accounts
  ensure_folders
  ensure_app
  ensure_settings
  ensure_certificate
  ensure_site
  ensure_units_and_scripts
  ensure_sudoers
  ensure_services
  ensure_domain_certificate
  report
}

main "$@"
