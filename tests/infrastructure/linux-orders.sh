#!/bin/sh
# Ocupa el lugar de systemctl y de docker en el servidor de prueba de linux.sh, donde ninguno de los dos funciona.
# Anota en /tmp/orders lo que les pide prepare-server.sh, y falla con la orden que esté escrita en /tmp/failing.
order="${0##*/} $*"
case "$order" in
  'systemctl is-active '*) exit 0 ;; # como si todo estuviera en marcha
  # El de verdad sabe responder esto mirando los archivos, si no intenta hablar con systemd.
  'systemctl is-enabled '*) exec env SYSTEMD_OFFLINE=1 /usr/bin/systemctl "$@" ;;
  'docker compose version' | 'docker buildx version') exit 0 ;;
esac
printf '%s\n' "$order" >> /tmp/orders
if [ -f /tmp/failing ] && [ "$(cat /tmp/failing)" = "$order" ]; then exit 1; fi
if [ "$order" = 'systemctl reload nginx.service' ]; then exec nginx -s reload; fi
