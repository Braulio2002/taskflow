# TaskFlow

Sistema de gestión de tareas con tres servicios: una API en Node, un worker en Python que genera reportes y una web en React.

> **En construcción.** Hoy se puede crear una cuenta, llevar las tareas y generar un reporte con su archivo CSV o JSON. Lo que falta está en [En qué va](#en-qué-va).

## Cómo ejecutarlo

Solo necesitas Docker con Compose. Probado con Docker 29.6 y Compose 5.1.

```bash
docker compose up --build
```

Después abre <http://localhost:8080> y crea una cuenta: no hay ninguna de fábrica.

No hace falta un archivo `.env`: las claves se generan al azar en el primer arranque y quedan en volúmenes de Docker, cada servicio con las suyas.

Los comandos con `bash` necesitan Git y Bash; en Windows, ejecútalos en Git Bash. Los comandos con `npm` necesitan Node 24, desde la versión 24.11, y antes un `npm ci` dentro de `api/` o `web/`. Los del worker necesitan [uv](https://docs.astral.sh/uv/), que baja solo la versión de Python que falta.

| Quiero… | Comando |
|---|---|
| Comprobar que todo quedó bien, con el sistema en marcha | `bash tests/infrastructure/check.sh` |
| Comprobar qué pasa al apagar una parte, y que los datos y la sesión siguen ahí | `bash tests/infrastructure/restart.sh` |
| Probar las migraciones de ida y de vuelta | `bash tests/infrastructure/migrations.sh` |
| Revisar la API o la web, dentro de su carpeta | `npm run check` |
| Probar la API o la web, dentro de su carpeta | `npm test` |
| Revisar el worker | `bash worker/check.sh` |
| Probar el worker | `uv run --directory worker --locked pytest --cov` |
| Ver los mensajes que nadie pudo procesar, sin sacarlos de su cola | `docker compose run --rm dead-letters` |
| Bajar los navegadores, una sola vez y dentro de `web/` | `npx playwright install chromium firefox webkit` |
| Recorrer la web en Chromium, Firefox, WebKit y un tamaño de teléfono, dentro de `web/` y con el sistema en marcha | `npm run test:e2e` |
| Revisar el código antes de subirlo | `bash scripts/check-repository.sh` |
| Buscar vulnerabilidades en las imágenes | `bash scripts/scan-images.sh` |
| Apagarlo y conservar los datos | `docker compose down` |
| Empezar de cero, borrando datos y claves | `docker compose down -v` |

## En qué pantallas se ve

En computadora, la web es una ventana sobre un fondo de cubos. En tabletas y teléfonos, hasta 860 píxeles de ancho, ocupa toda la pantalla y no descarga esa imagen.

En un monitor grande crece sola, hasta 2,1 veces su tamaño, desde Chrome y Edge 140, Safari 26 y Firefox 158. En las versiones anteriores se queda en su tamaño normal.

Al ampliar con Ctrl y +, la web deja de crecer por su cuenta, así que en un monitor grande los primeros pasos casi no se notan. Los textos llegan al doble de su tamaño al 500 % o antes, en 2560 × 1305 y en 3840 × 2025: las pruebas lo comprueban con el título de la página y el nombre de una tarea. Falta comprobar hasta dónde deja ampliar Safari en una Mac.

## Dónde está cada cosa

| Carpeta | Qué hay |
|---|---|
| [`api/`](api) | Servicio A, en Node: cuentas, sesiones, tareas y pedidos de reportes |
| [`worker/`](worker) | Servicio B, en Python: mantiene una copia de las tareas, y con ella calcula los reportes y escribe sus archivos sin preguntarle a la API |
| [`web/`](web) | Servicio C, en React |
| [`contracts/`](contracts) | Lo que los servicios se prometen: la [API](contracts/openapi.json), los [eventos](contracts/events), con un ejemplo de cada uno, y los [casos del promedio](contracts/rules) que prueban los dos servicios |
| [`database/`](database) | Migraciones SQL, una carpeta por base |
| [`infrastructure/`](infrastructure) | Nginx, PostgreSQL, RabbitMQ y las tareas de arranque |
| [`tests/`](tests) | Pruebas del sistema completo y de las migraciones |
| [`scripts/`](scripts) | Los controles que corren igual en tu equipo y en CI |
| [`docs/`](docs) | [Requisitos](docs/requirements.md), [decisiones](docs/adr/README.md), [glosario](docs/glossary.md) y [excepciones](docs/exceptions.md) |

## En qué va

| Fase | Qué trae | Estado |
|---|---|---|
| 0 | La base: claves, PostgreSQL, RabbitMQ y migraciones | Lista |
| 1 | Cuentas y sesiones, en la API y en la web | Lista |
| 2 | Tareas, y su copia en el worker | Lista |
| 3 | Reportes, de punta a punta | Lista |
| 4 | Pruebas de carga, de cola caída y de los recorridos completos. Las de cuentas, tareas y reportes ya están | Sigue |
| 5 | Linux y diseño en AWS | Pendiente |
| 6 | Documentación y cierre | Pendiente |

El código está en inglés; los comentarios y la documentación, en español. Las convenciones están en [CONTRIBUTING.md](CONTRIBUTING.md).
