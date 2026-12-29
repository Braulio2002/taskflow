# TaskFlow

Sistema de gestión de tareas con tres servicios: una API en Node, un worker en Python que genera reportes y una web en React.

> **En construcción.** Hoy levanta la base: claves generadas, PostgreSQL y RabbitMQ. Lo que falta está en [En qué va](#en-qué-va).

## Cómo ejecutarlo

Solo necesitas Docker con Compose. Probado con Docker 29.6 y Compose 5.1.

```bash
docker compose up --build
```

No hace falta un archivo `.env`: las claves se generan al azar en el primer arranque y quedan en volúmenes de Docker, cada servicio con las suyas.

Los comandos con `bash` necesitan Git y Bash. En Windows, ejecútalos en Git Bash.

| Quiero… | Comando |
|---|---|
| Comprobar que todo quedó bien, con el sistema en marcha | `bash tests/infrastructure/check.sh` |
| Comprobar que apagarlo no pierde los datos | `bash tests/infrastructure/restart.sh` |
| Probar las migraciones de ida y de vuelta | `bash tests/infrastructure/migrations.sh` |
| Revisar el código antes de subirlo | `bash scripts/check-repository.sh` |
| Buscar vulnerabilidades en las imágenes | `bash scripts/scan-images.sh` |
| Apagarlo y conservar los datos | `docker compose down` |
| Empezar de cero, borrando datos y claves | `docker compose down -v` |

## Dónde está cada cosa

| Carpeta | Qué hay |
|---|---|
| [`database/`](database) | Migraciones SQL, una carpeta por base |
| [`infrastructure/`](infrastructure) | PostgreSQL, RabbitMQ y las tareas de arranque |
| [`tests/`](tests) | Pruebas del sistema completo y de las migraciones |
| [`scripts/`](scripts) | Los controles que corren igual en tu equipo y en CI |
| [`docs/`](docs) | [Requisitos](docs/requirements.md), [decisiones](docs/adr/README.md), [glosario](docs/glossary.md) y [excepciones](docs/exceptions.md) |

## En qué va

| Fase | Qué trae | Estado |
|---|---|---|
| 0 | La base: claves, PostgreSQL, RabbitMQ y migraciones | Lista |
| 1 | Cuentas y sesiones, en la API y en la web | Sigue |
| 2 | Tareas, y su copia en el worker | Pendiente |
| 3 | Reportes, de punta a punta | Pendiente |
| 4 | Pruebas de extremo a extremo, de fallos, de carga y de accesibilidad | Pendiente |
| 5 | Linux y diseño en AWS | Pendiente |
| 6 | Documentación y cierre | Pendiente |

El código está en inglés; los comentarios y la documentación, en español. Las convenciones están en [CONTRIBUTING.md](CONTRIBUTING.md).
