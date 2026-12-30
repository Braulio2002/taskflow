#!/usr/bin/env bash
# Comprueba la puerta de entrada: lo que Nginx entrega, lo que protege y lo que le pasa a la API.
# Lo ejecuta tests/infrastructure/check.sh, y también se puede usar solo con el sistema en marcha.
# Usa "private-marker" donde irían los datos de una persona: check.sh revisa que no quede en los registros.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."
ANSWERS=$(mktemp -d)
trap 'rm -rf "$ANSWERS"' EXIT
# shellcheck source=tests/infrastructure/expect.sh
. tests/infrastructure/expect.sh
# shellcheck source=tests/infrastructure/requests.sh
. tests/infrastructure/requests.sh

UUID_V4='^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
yes_if() { if "$@"; then echo yes; else echo no; fi; }
# id_is: qué trae como código la última respuesta
id_is() { if [[ "$(field correlationId)" =~ $UUID_V4 ]]; then echo valid; else echo invalid; fi; }

# protections: cuántas veces viene cada cabecera de seguridad en la última respuesta
protections() {
  local name
  for name in Content-Security-Policy X-Content-Type-Options X-Frame-Options Referrer-Policy \
    Permissions-Policy Cross-Origin-Opener-Policy Cross-Origin-Resource-Policy; do
    header "$name" | grep -c . || true
  done | tr -d '\n'
}

expect_equal "FR-19 the web answers on its port" "200" "$(ask /)"
expect_equal "the page is protected" "1111111" "$(protections)"
expect_equal "the page is always checked again" "no-cache" "$(header Cache-Control)"
expect_equal "Nginx does not tell its version" "nginx" "$(header Server)"
script=$(grep -oE '/assets/index-[^"]+\.js' "$ANSWERS/body" | head -n 1 || true)
expect_equal "the page loads its script" "yes" "$(yes_if test -n "$script")"

expect_equal "every page of the web is served" "200 text/html" "$(ask /tasks) $(header Content-Type | cut -d ';' -f 1)"
expect_equal "a file of the web is served" "200" "$(ask "$script" --header 'Accept-Encoding: gzip')"
expect_equal "a file of the web is protected" "1111111" "$(protections)"
expect_equal "a file of the web is compressed and kept" "gzip Accept-Encoding public, max-age=31536000, immutable" \
  "$(header Content-Encoding) $(header Vary) $(header Cache-Control)"
expect_equal "a file that no longer exists is not a page" "404" "$(ask /assets/index-old.js)"
# Una dirección desconocida la resuelve la web, así que aquí responde la página y no la API.
ask /health/ready > "$ANSWERS/code"
expect_equal "the health of the API is not published" "text/html" "$(header Content-Type | cut -d ';' -f 1)"
ask /metrics > "$ANSWERS/code"
expect_equal "the metrics of the API are not published" "text/html" "$(header Content-Type | cut -d ';' -f 1)"
expect_equal "nor under the address of the API" "404 ROUTE_NOT_FOUND" "$(ask /api/metrics) $(field code)"
expect_equal "a redirect does not tell the port of the container" "301 /api/" "$(ask /api) $(header Location)"

id=$(random_id)
expect_equal "the API answers through the entrance" "404 ROUTE_NOT_FOUND" \
  "$(ask '/api/v1/nothing?search=private-marker' --header "X-Correlation-Id: $id") $(field code)"
expect_equal "an answer of the API is protected" "1111111" "$(protections)"
expect_equal "an answer of the API is not stored" "no-store" "$(header Cache-Control)"
expect_equal "the answer carries the id of the request" "$id" "$(field correlationId)"
for service in web api; do
  docker compose logs --no-color --since 1m "$service" > "$ANSWERS/log"
  expect_equal "the log of $service carries the id of the request" "yes" "$(yes_if grep -q "$id" "$ANSWERS/log")"
done
ask /api/v1/nothing --header 'X-Correlation-Id: private-marker' > "$ANSWERS/code"
expect_equal "an invalid id is replaced" "valid" "$(id_is)"

head -c 70000 /dev/zero | tr '\0' 'a' > "$ANSWERS/large"
expect_equal "a request that is too large stops at the entrance" "413 PAYLOAD_TOO_LARGE application/problem+json" \
  "$(ask /api/v1/sessions --data-binary @large) $(field code) $(header Content-Type)"
expect_equal "an answer of Nginx is protected" "1111111" "$(protections)"
expect_equal "an answer of Nginx has an id to look for" "valid" "$(id_is)"

expect_equal "another site cannot renew a session" "403 CROSS_SITE_REQUEST" \
  "$(ask /api/v1/sessions/current/tokens --request POST --header 'Sec-Fetch-Site: cross-site') $(field code)"

# Cada intento dice venir de otra dirección. Si se le creyera, el sexto pasaría.
stranger="{\"email\":\"private-marker-$(random_id)@example.com\",\"password\":\"private-marker\"}"
codes=""
for attempt in 1 2 3 4 5 6; do
  codes="$codes$(send /api/v1/sessions "$stranger" --header "X-Forwarded-For: 203.0.113.$attempt") "
done
expect_equal "FR-03 an invented address does not give more attempts" "401 401 401 401 401 429 TOO_MANY_ATTEMPTS" \
  "$codes$(field code)"

# Va al final: después de esto, la entrada rechaza por unos segundos lo que venga de aquí.
from_answers --parallel --parallel-max 20 --write-out '%{http_code}\n' --output 'burst-#1' --data '{}' \
  "$URL/api/v1/sessions?n=[1-60]" > "$ANSWERS/codes"
expect_equal "too many requests in a row are rejected" "yes" "$(yes_if grep -q '^429$' "$ANSWERS/codes")"
expect_equal "the rejection has the format of the API" "yes" \
  "$(yes_if grep -q '"code":"TOO_MANY_REQUESTS"' "$ANSWERS"/burst-*)"

exit "$failures"
