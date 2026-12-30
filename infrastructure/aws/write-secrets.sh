#!/bin/sh
# Contenedor de inicio de cada tarea de ECS (ADR 0014). ECS entrega las claves como variables de entorno y la
# aplicación las lee de archivos (ADR 0009). También abre las carpetas que Fargate monta a nombre de root.
set -eu
umask 077

# SECRET_FILES son pares VARIABLE:archivo. OWNER es el usuario del contenedor que los lee.
for pair in ${SECRET_FILES:-}; do
  file="/run/secrets/${pair#*:}"
  # Se pide por el nombre de la variable: la clave no pasa por la línea de comandos.
  printenv "${pair%%:*}" > "$file"
  chown "$OWNER" "$file"
  chmod 0400 "$file"
done
chmod 0755 /run/secrets
chmod 1777 /mnt/tmp

# Solo el worker tiene carpeta de reportes, con el dueño y los permisos de Compose (ADR 0005).
if [ -d /mnt/reports ]; then
  chown 10001:2000 /mnt/reports
  chmod 2750 /mnt/reports
fi
