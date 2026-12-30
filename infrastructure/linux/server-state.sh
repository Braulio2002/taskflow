#!/usr/bin/env bash
# Cambios que se hacen solo si hacen falta, para que ejecutar el script otra vez no cambie nada.
# Con DRY_RUN=true solo dice qué haría. Se carga con ".", no se ejecuta.
CHANGES=0
DRY_RUN=false

fail() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

# change <descripción> <orden...>: cuenta el cambio y lo hace, salvo en --dry-run
change() {
  local what=$1
  shift
  CHANGES=$((CHANGES + 1))
  if [[ "$DRY_RUN" == true ]]; then
    printf 'would %s\n' "$what"
    return
  fi
  printf '%s\n' "$what"
  "$@"
}

# has_state <ruta> <dueño:grupo> <permisos>
has_state() {
  [[ -e "$1" ]] && [[ "$(stat -c '%U:%G %a' "$1")" == "$2 $3" ]]
}

# ensure_folder <ruta> <dueño:grupo> <permisos>
ensure_folder() {
  has_state "$1" "$2" "$3" ||
    change "set folder $1 ($2 $3)" install -d -o "${2%:*}" -g "${2#*:}" -m "$3" "$1"
}

# write_file <ruta> <permisos> <contenido>: escribe el archivo completo o nada
write_file() {
  printf '%s\n' "$3" > "$1.new"
  chown root:root "$1.new"
  chmod "$2" "$1.new"
  mv "$1.new" "$1"
}

# ensure_file <ruta> <permisos> <contenido>: un archivo de root con exactamente ese contenido
ensure_file() {
  if has_state "$1" root:root "$2" && [[ "$(< "$1")" == "$3" ]]; then return; fi
  change "write $1 (root:root $2)" write_file "$1" "0$2" "$3"
}

# setting <texto de server.env> <nombre>: el valor de una línea NOMBRE=valor
setting() {
  local line
  while IFS= read -r line; do
    if [[ "$line" == "$2="* ]]; then
      printf '%s' "${line#*=}"
      return
    fi
  done <<< "$1"
}
