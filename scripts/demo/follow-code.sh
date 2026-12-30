#!/usr/bin/env bash
# Sigue por los tres servicios el código que la pantalla muestra junto a un error, como 7F3A-91C2.
# Uso, con el sistema en marcha: bash scripts/demo/follow-code.sh 7F3A-91C2
set -euo pipefail
cd "$(dirname "$0")/../.."
code=$(printf '%s' "${1:-}" | tr -d '-' | tr 'A-F' 'a-f')
if [[ ! "$code" =~ ^[0-9a-f]{8}$ ]]; then
  printf 'Escribe el código como sale en la pantalla: bash scripts/demo/follow-code.sh 7F3A-91C2\n' >&2
  exit 2
fi

lines=$(docker compose logs --no-log-prefix --since 24h web api worker | grep -E "\"correlationId\": ?\"$code" || true)
if [[ -z "$lines" ]]; then
  printf 'Nadie registró el código %s en las últimas 24 horas.\n' "$1"
  exit 1
fi

# Nginx anota una petición al terminarla y con la hora en segundos, así que puede salir unas líneas antes de su lugar.
printf '%s\n' "$lines" | awk '
  function value(name,    text) {
    if (!match($0, "\"" name "\": ?(\"[^\"]*\"|[0-9.]+)")) return ""
    text = substr($0, RSTART, RLENGTH)
    sub("^\"" name "\": ?", "", text)
    gsub("\"", "", text)
    return text
  }
  {
    moment = value("time") value("timestamp")
    what = value("message") " " value("method") " " value("route") value("path") " " value("status") " " \
      value("type") value("code")
    gsub(/ +/, " ", what)
    printf "%s  %-6s  %s\n", substr(moment, 12, 12), value("service"), what
  }' | sort
