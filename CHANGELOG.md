# Cambios

Este archivo sigue el formato de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [versionado semántico](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-30

La primera versión completa.

### Agregado

- Un servidor Linux que se prepara con un script: usuario de servicio, permisos, Nginx con HTTPS, arranque con systemd y un respaldo cifrado cada noche.
- `backup` y `restore`, para guardar las cuentas y las tareas en un archivo cifrado y volver a él.
- `delete-account`, para borrar una cuenta a pedido de su dueño en los dos servicios. Con `--repeat` repite los borrados después de restaurar un respaldo.
- `demo-data`, que crea una cuenta con 24 tareas de ejemplo.
- `GET /metrics` en la API, con las peticiones, los eventos sin enviar, los mensajes muertos, los reportes y las conexiones. Solo se ve desde dentro.
- El diseño para AWS en Terraform, validado y sin desplegar.
- Pruebas de carga con k6, de caídas del sistema completo, de respaldo y del servidor Linux.
- Dos ayudas para la demo: ver la diferencia entre la API y el worker, hasta por 10 minutos, y seguir el código de un error por los tres servicios.
- La licencia MIT, y en `/licenses.txt` las de todo lo que va en la web.
- Reportes: pedir uno, seguir sus pasos y bajarlo en CSV, que Excel abre en columnas, o en JSON. Avisa cuántas tareas cambiaron después y, si el worker no responde en 30 segundos, deja pedir otro.
- Limpieza diaria de lo que ya no se necesita: reportes y eventos de más de 30 días, y sesiones, intentos de ingreso y claves de envío vencidos.
- Un tope de 20 000 tareas por persona, que se puede cambiar, para que una sola cuenta no agote al worker.
- Tareas: crearlas, buscarlas, moverlas entre estados, editarlas y eliminarlas, en la API y en la web. Un envío repetido no duplica nada y dos ediciones a la vez no se pisan.
- El worker, que mantiene una copia de las tareas a partir de los eventos y sabe cuándo le falta uno. Ningún evento se pierde aunque se caigan la cola o la base.
- `docker compose run --rm dead-letters`, para ver los mensajes que nadie pudo procesar.
- Cuentas y sesiones: registro, ingreso con límite de intentos, renovación y cierre de sesión, en la API y en la web.
- La web, detrás de Nginx: es la única puerta de entrada, en el puerto 8080.
- La web se adapta a la pantalla: en computadora es una ventana sobre un fondo de cubos, que cabe entera en una laptop y crece en un monitor grande. En tabletas y teléfonos es una hoja blanca que llega a los bordes, con los cubos arriba en una imagen más liviana.
- Cada página pide sus archivos de una vez, para que en un teléfono con red lenta aparezca antes.
- Base del sistema en Docker Compose: PostgreSQL y RabbitMQ con claves generadas en el primer arranque, un usuario por servicio y las tablas de las dos bases.
