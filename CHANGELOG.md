# Cambios

Este archivo sigue el formato de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [versionado semántico](https://semver.org/lang/es/).

## [Sin publicar]

### Agregado

- Reportes: pedir uno, seguir sus pasos y bajarlo en CSV, que Excel abre en columnas, o en JSON. Avisa cuántas tareas cambiaron después y, si el worker no responde en 30 segundos, deja pedir otro.
- Limpieza diaria de lo que ya no se necesita: reportes y eventos de más de 30 días, y sesiones, intentos de ingreso y claves de envío vencidos.
- Un tope de 20 000 tareas por persona, que se puede cambiar, para que una sola cuenta no agote al worker.
- Tareas: crearlas, buscarlas, moverlas entre estados, editarlas y eliminarlas, en la API y en la web. Un envío repetido no duplica nada y dos ediciones a la vez no se pisan.
- El worker, que mantiene una copia de las tareas a partir de los eventos y sabe cuándo le falta uno. Ningún evento se pierde aunque se caigan la cola o la base.
- `docker compose run --rm dead-letters`, para ver los mensajes que nadie pudo procesar.
- Cuentas y sesiones: registro, ingreso con límite de intentos, renovación y cierre de sesión, en la API y en la web.
- La web, detrás de Nginx: es la única puerta de entrada, en el puerto 8080.
- La web se adapta a la pantalla: en computadora es una ventana sobre un fondo de cubos, que cabe entera en una laptop y crece en un monitor grande. En tabletas y teléfonos la ocupa toda, sin descargar el fondo.
- Base del sistema en Docker Compose: PostgreSQL y RabbitMQ con claves generadas en el primer arranque, un usuario por servicio y las tablas de las dos bases.
