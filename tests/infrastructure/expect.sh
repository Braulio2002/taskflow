#!/bin/sh
# Comparaciones que comparten las pruebas de infraestructura. Se carga con ".", no se ejecuta.
failures=0

report_failure() {
  printf 'FAIL  %s\n      expected: %s\n      got: %s\n' "$1" "$2" "$3"
  failures=$((failures + 1))
}

# expect_equal <descripción> <valor exacto> <respuesta>
expect_equal() {
  if [ "$3" = "$2" ]; then printf 'ok    %s\n' "$1"; else report_failure "$1" "$2" "$3"; fi
}

# expect_error <descripción> <parte del mensaje> <respuesta>: solo para mensajes de error
expect_error() {
  case "$3" in
    *"$2"*) printf 'ok    %s\n' "$1" ;;
    *) report_failure "$1" "$2" "$3" ;;
  esac
}
