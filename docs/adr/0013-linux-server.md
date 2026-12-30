# ADR 0013: Un servidor Linux que se prepara con un script y respalda cifrado

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El reto pide usuarios y permisos, Nginx y automatización en Linux. No hay un servidor para probarlo, y el sistema ya se levanta con Docker Compose. Falta decidir quién lo arranca, quién puede tocarlo, cómo se entra por HTTPS y cómo se recuperan los datos.

## Opciones

| Tema | Elegida | Descartada y por qué |
|---|---|---|
| Preparar el equipo | Un script de Bash que se puede repetir | Ansible: otra herramienta que instalar y defender para un solo equipo |
| Arrancar los contenedores | systemd, como root | Poner a un usuario en el grupo `docker`: equivale a darle root. Docker sin root: cambia redes y volúmenes, y no se pudo probar |
| Actualizar | Construir la versión nueva y recargar lo que está en marcha | Reiniciar el servicio: todo queda apagado mientras construye, y si la construcción falla no vuelve |
| HTTPS | El Nginx del equipo, delante del contenedor web | Publicar el contenedor en internet: el certificado y su renovación quedarían dentro de la imagen |
| Qué se respalda | Las cuentas y las tareas | La base entera: llevaría sesiones, intentos y eventos que al volver no sirven, y los reportes sin sus archivos |
| Cifrado | `age` con clave pública | Una contraseña: tendría que estar en el servidor, y quien lo tome abriría todos los respaldos |

## Decisión

- `infrastructure/linux/prepare-server.sh` prepara un Ubuntu 24.04. Ejecutarlo otra vez no cambia nada, y así también se actualiza.
- **Actualización.** La versión nueva se construye al lado de la que está en marcha. Si falla, la anterior sigue atendiendo y sigue en su carpeta. Si sale bien, Compose cambia solo los contenedores que hacen falta, sin apagar los demás. Al terminar, el script anota en `/var/lib/taskflow/deployed` una huella de la aplicación y de `server.env`. La siguiente ejecución compara con ella, y por eso también aplica un ajuste cambiado a mano, o una versión que se copió antes de que el script se cortara.
- **Usuarios.** `taskflow` no tiene contraseña ni consola y solo es dueño de la carpeta de respaldos. El código, Compose y las unidades son de `root`. El grupo `taskflow-operators` puede reiniciar el servicio, y ver su estado, sus registros y si los respaldos salen, con `sudo` y nada más.
- **Entrada.** Nginx atiende con TLS 1.2 y 1.3, redirige HTTP y agrega HSTS. La red `edge` tiene una subred fija, y la web solo cree la dirección que le informa su puerta de enlace. Así cada persona conserva sus propios límites.
- **Respaldo.** Cada noche, `pg_dump` de las tablas `users` y `tasks` con el usuario de la API, cifrado para una clave pública. La privada nunca queda en el servidor. Otra tarea borra los de más de 30 días y deja siempre el más nuevo. Si ese tiene más de un día, termina con error, para que se note que dejaron de hacerse.
- **Restauración.** En una transacción: cierra las sesiones, pasa el contador de cada persona a la hora actual en milisegundos y descarta los eventos anteriores. El worker ve un salto y pide la copia completa en el siguiente reporte (ADR 0003). Del aviso de una cuenta borrada que no llegó a salir no se descarta nada. Después se repiten los borrados de cuentas con `delete-account --repeat`.

## Consecuencias

- Al aplicar una versión hay un corte, lo que tardan en arrancar los contenedores que cambian. Si la versión se construye pero no arranca, la anterior ya no está en marcha: el script termina con error, y se vuelve a ella con el mismo script.
- El servidor no envía avisos. Un respaldo que falla deja su unidad como fallida, y hay que mirarlo ([operación](../operations.md)).
- Al restaurar se pierde lo posterior al respaldo, hasta un día (RPO de 24 h), y el historial de reportes. Se vuelven a generar.
- Un token de acceso entregado antes de restaurar sigue valiendo hasta que vence, 15 minutos como máximo (ADR 0008).
- Las copias del worker de cuentas creadas después del respaldo quedan sin dueño en su base. Nadie puede leerlas, pero siguen ahí.
- `age` no firma: quien tenga la clave pública puede crear un archivo que se descifre. La carpeta de respaldos solo la escriben `taskflow` y `root`.
- Los respaldos quedan en el mismo equipo. Copiarlos fuera, junto con el registro de cuentas borradas, queda por hacer.
- Cualquier proceso del servidor puede entrar por `127.0.0.1` e inventar la dirección que informa. Se acepta, porque en el equipo solo entra quien administra.
- El script no toca el cortafuegos ni la configuración de SSH.

## Qué se comprobó

`tests/infrastructure/linux.sh`, en un contenedor de Ubuntu 24.04, y `tests/infrastructure/backup.sh`, en una copia aparte del sistema. En la primera, `systemctl` y `docker` solo anotan lo que el script les pide.

A mano, el 29/12/2026, en un contenedor con systemd en marcha y un Docker de prueba: el primer arranque, la recarga, una versión que falla y se aplica en la siguiente ejecución, la renovación del certificado propio y un respaldo que falla. No se probaron el encendido de un equipo real, todas las restricciones de las unidades, ni la emisión de un certificado con certbot.
