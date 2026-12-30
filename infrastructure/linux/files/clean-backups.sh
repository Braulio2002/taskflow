#!/bin/sh
# Borra los respaldos con más días que su retención. El más nuevo se queda siempre: si los respaldos dejan de hacerse,
# no se pierde el último. Y si pasó más de un día desde ese, termina con error, para que la unidad figure como fallida.
# La API y el worker limpian por su cuenta lo que guardan ellos.
# Uso: clean-backups.sh <carpeta>
set -eu

folder=$1
days=${TASKFLOW_BACKUP_RETENTION_DAYS:-30}
case "$days" in
  '' | *[!0-9]*)
    printf 'TASKFLOW_BACKUP_RETENTION_DAYS must be a number of days\n' >&2
    exit 1
    ;;
esac

# El nombre lleva la fecha, así que el último en orden alfabético es el más nuevo.
newest=""
for file in "$folder"/taskflow-api-*.dump.age; do
  newest=$file
done
for file in "$folder"/taskflow-api-*.dump.age; do
  [ -f "$file" ] && [ "$file" != "$newest" ] || continue
  old=$(find "$file" -mtime +"$days")
  if [ -n "$old" ]; then
    rm -f "$file" "$file.sha256"
    printf 'old backup deleted: %s\n' "${file##*/}"
  fi
done
# Lo que dejó a medias un respaldo que se cortó.
find "$folder" -maxdepth 1 -name '.taskflow-api-*.partial' -mtime +0 -delete

if [ ! -f "$newest" ] || [ -n "$(find "$newest" -mtime +0)" ]; then
  printf 'there is no backup from the last 24 hours: check taskflow-backup.service\n' >&2
  exit 1
fi
