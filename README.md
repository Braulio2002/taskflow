# TaskFlow

Una persona lleva sus tareas y pide reportes de cuánto se demora. Son tres servicios: una API en Node, un worker en Python que arma los reportes y una web en React. Si se cae la cola o el worker, se sigue trabajando y no se pierde nada.

<table>
<tr><th align="left">API</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/typescript/typescript-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;TypeScript</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/nodejs/nodejs-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Node.js</kbd>
<kbd><picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.simpleicons.org/fastify/white"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/fastify/fastify-original.svg" width="24" height="24" align="absmiddle" alt=""></picture>&nbsp;Fastify</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/postgresql/postgresql-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;PostgreSQL</kbd>
</td></tr>
<tr><th align="left">Worker</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/python/python-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Python</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/postgresql/postgresql-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;PostgreSQL</kbd>
</td></tr>
<tr><th align="left">Web</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/react/react-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;React</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/typescript/typescript-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;TypeScript</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/vitejs/vitejs-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Vite</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/nginx/nginx-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Nginx</kbd>
</td></tr>
<tr><th align="left">Cola</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/rabbitmq/rabbitmq-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;RabbitMQ</kbd>
</td></tr>
<tr><th align="left">Infraestructura</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/docker/docker-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Docker</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/linux/linux-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Linux</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/terraform/terraform-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Terraform</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/amazonwebservices/amazonwebservices-plain-wordmark.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;AWS&nbsp;(diseño)</kbd>
</td></tr>
<tr><th align="left">Pruebas y CI</th><td>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/vitest/vitest-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Vitest</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/pytest/pytest-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;pytest</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/playwright/playwright-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;Playwright</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/k6/k6-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;k6</kbd>
<kbd><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.17.0/icons/githubactions/githubactions-original.svg" width="24" height="24" align="absmiddle" alt="">&nbsp;GitHub&nbsp;Actions</kbd>
</td></tr>
</table>

## Cómo ejecutarlo

Necesitas Docker con Compose, unos 4 GB de memoria para Docker y el puerto 8080 libre. No hace falta un archivo `.env` ni instalar nada más.

```bash
docker compose up --build
```

Abre <http://localhost:8080> y crea una cuenta. Si prefieres una con tareas ya cargadas, en otra terminal:

```bash
docker compose run --rm demo-data
```

Las claves se generan al azar en el primer arranque y quedan en volúmenes de Docker, cada servicio con las suyas. Probado con Docker 29.6 y Compose 5.1. La primera vez descarga y construye todo: menos de un minuto en los equipos limpios de CI, y 7 min 39 s en la PC de las mediciones, con un disco mecánico. Después levanta en menos de un minuto.

Para apagarlo y conservar los datos, `docker compose down`. Para borrarlo todo, `docker compose --profile tasks down -v`.

## Lo que pide el reto y dónde está

| El reto pide | Dónde está | Cómo comprobarlo |
|---|---|---|
| Servicio A: API de tareas con JWT básico | [`api/`](api), con su [contrato](contracts/openapi.json) | `npm test` dentro de `api/` |
| SOLID y al menos dos patrones con un propósito | [Seis patrones, cada uno con su problema](docs/architecture.md#patrones-cada-uno-con-su-problema) | Los enlaces llevan al archivo |
| Servicio B en Python: reacciona a eventos y genera un reporte | [`worker/`](worker): escribe CSV y JSON | Pide un reporte en la web y descárgalo |
| Servicio C: web que consume la API con sus estados y errores | [`web/`](web) | `npm run test:e2e` dentro de `web/` |
| Comunicación por HTTP o cola | RabbitMQ, con el evento guardado junto al cambio ([ADR 0002](docs/adr/0002-queue-with-transactional-outbox.md)) | `bash scripts/demo/watch-copy.sh` y apaga la cola |
| Todo con un comando | [`docker-compose.yml`](docker-compose.yml) | `bash tests/infrastructure/check.sh` |
| Linux: usuarios, permisos, Nginx y automatización | [`infrastructure/linux/`](infrastructure/linux) y su [ADR](docs/adr/0013-linux-server.md) | `bash tests/infrastructure/linux.sh` |
| AWS, en teoría o como código | [Diseño](docs/aws.md) y [Terraform](infrastructure/aws) validado, sin desplegar | `bash scripts/check-repository.sh` |
| Pruebas unitarias | 1345 pruebas unitarias y de integración: 445 de la API, 390 del worker y 510 de la web, con más del 96 % de las ramas cubiertas | `npm test` y `uv run --directory worker --locked pytest --cov` |
| Cero credenciales escritas | Se crean solas ([ADR 0009](docs/adr/0009-secrets-on-first-start.md)) | CI busca claves en los archivos y en todo el historial |
| Commits ordenados | Uno por cambio. Los que agregan o corrigen algo citan su requisito | `git log` |

## Cómo funciona

```mermaid
flowchart LR
  browser([Navegador]) -->|puerto 8080| web[web<br/>Nginx y React]
  web -->|/api/| api[api<br/>Node]
  api --> apidb[(Base de la API)]
  api <-->|eventos y respuestas| queue{{RabbitMQ}}
  queue <--> worker[worker<br/>Python]
  worker --> workerdb[(Copia de las tareas)]
  worker -->|CSV y JSON| files[/Reportes/]
  files --> api
```

Cuando una tarea cambia, la API guarda el cambio y su aviso en una misma transacción. Después lo envía por la cola. El worker mantiene con esos avisos su propia copia de las tareas, y con ella arma cada reporte. Solo si nota que le falta un cambio le pide a la API una copia completa.

Los diagramas completos, los datos y los patrones están en [arquitectura](docs/architecture.md).

## Por qué así

| Decisión | Por qué | Qué cuesta |
|---|---|---|
| El reporte lo hace otro servicio, por una cola | Si el worker cae, las tareas siguen. Si vuelve, se pone al día solo | La copia va un poco detrás, normalmente menos de un segundo |
| El aviso se guarda junto con el cambio | Entre guardar y avisar puede haber un corte. Así no se pierde el aviso | Una tabla más y un proceso que la vacía |
| Cada cambio lleva un número por persona | Con un solo dato el worker sabe si algo llegó repetido o si falta. Un reporte nunca sale incompleto en silencio | Los cambios de una misma persona se guardan de uno en uno |
| Un solo consumidor a la vez | El orden importa más que la velocidad | Un segundo worker da respaldo, no velocidad |
| Token de 15 minutos en memoria y renovación en una cookie que los scripts no leen | Lo que dura no se puede robar con un script | Un token copiado sirve hasta que vence |
| Fastify con las piezas conectadas a mano, y no NestJS | Se ve qué depende de qué, sin decoradores | Más líneas donde se conecta todo |

Cada decisión tiene su [ADR](docs/adr/README.md), con lo que se descartó.

## Qué se midió

El 29 y el 30/12/2026, en una PC con Core i5-11400F y 16 GB, Windows 11, y Docker con 6 procesadores, 4 GB y los datos en un disco mecánico. Las metas están en [requisitos](docs/requirements.md).

| Qué | Meta | Medido | Cómo repetirlo |
|---|---|---|---|
| Leer tareas, con 50 personas a la vez (p95) | 200 ms | 4 ms, y 6 ms en una cuenta de 10 000 tareas | `bash tests/load/run.sh` |
| Crear o cambiar una tarea, con la misma carga (p95) | 300 ms | 161 ms | `bash tests/load/run.sh` |
| Un reporte, desde que se pide hasta que se ve (p95) | 5 s | 3.9 s | `bash tests/load/run.sh` |
| Igualar la copia después de 60 s sin cola | 30 s | 10 s | `bash tests/infrastructure/outages.sh` |
| Primer arranque, sin imágenes descargadas | 5 min | Entre 37 y 47 s en los equipos limpios de CI. **En esta PC, 7 min 39 s: no cumple** | `bash tests/infrastructure/first-start.sh` |
| Memoria de todo el sistema, recién levantado | 2 GB | 300 MB | `bash tests/infrastructure/first-start.sh` |
| JavaScript comprimido de la primera carga | 150 kB | 145 kB | `npm run build && npm run check:size` dentro de `web/` |
| Contenido principal a la vista, en un teléfono | 2.5 s | Entre 2.4 y 2.5 s, simulado con Lighthouse | Lighthouse 13.9 |
| Volver desde un respaldo | 1 hora | Entre 18 y 24 s | `bash tests/infrastructure/backup.sh` |

Algunas cifras necesitan contexto:

- **El primer arranque depende del disco y de la red.** CI lo mide con cada cambio en equipos de GitHub sin nada descargado, Intel y ARM: siete arranques, todos en menos de 50 s. En esta PC no llegó a la meta, con un Docker vacío, y el límite es el disco mecánico: mientras se descomprimían las imágenes, copiar dos archivos pequeños tardó 46 s.
- **El reporte es lo más ajustado.** Mientras las 50 personas trabajan se piden 60 reportes en dos minutos, desde 11 cuentas. Son más de los 50 que todas juntas podrían pedir con su límite de 30 por hora. Seis personas pidiendo sin pausa llegan a 5.8 s: ese es el techo de un solo worker, unos 1.6 reportes por segundo.
- **Con la carga, la memoria llega a 650 MB,** sumando el pico de cada contenedor.
- **En un teléfono lento, las tareas aparecen después que el ingreso.** Con la red y el procesador frenados de verdad, el ingreso se ve en 2.3 s y las tareas en 2.8 s, porque además esperan a la API.
- **La cobertura no dice si las pruebas detectan errores.** Por eso se cambió el código a propósito en las reglas del negocio: las pruebas notaron el 81 % de los cambios en la API y el 96 % en el worker.

## Límites conocidos

- **Hay un PostgreSQL y un RabbitMQ.** Si cae la base no se puede trabajar: la web muestra el error y se recupera sola cuando la base vuelve. Con la cola caída se sigue trabajando.
- **Un solo worker procesa a la vez.** Otro sirve de relevo, no da más velocidad ([ADR 0004](docs/adr/0004-single-active-consumer.md)).
- **Los respaldos quedan en el mismo servidor.** Si se pierde el equipo, se pierden con él.
- **Un token copiado sirve hasta 15 minutos**, aunque se cierre la sesión. Los demás riesgos que se aceptan están en [seguridad](docs/security.md#riesgos-aceptados).
- **No se probó:** Safari en una Mac real, un lector de pantalla con una persona, el arranque con systemd en un servidor ni nada en AWS. Tampoco hubo una prueba de intrusión externa.
- **En la PC de las mediciones, Windows a veces corta o deja colgada una conexión a `localhost`** por varios segundos. También pasa con un servidor sin Docker, y no se encontró la causa. Al repetirla, responde.

## Con una semana más

En este orden:

1. **Sacar los respaldos del servidor** y ensayar la vuelta en otro equipo.
2. **Lo que falta para AWS:** guardar los reportes en S3 y cifrar la conexión con la cola. La lista completa está en [su diseño](docs/aws.md#lo-que-falta-antes-de-desplegar).
3. **Ver todo en un solo lugar:** trazas con OpenTelemetry, tableros en Grafana y avisos de errores. Las métricas ya se publican; falta quien las recoja.
4. **Correo:** confirmar la cuenta y recuperar la contraseña. También cierra el riesgo de saber quién tiene cuenta.
5. **Que cada persona elimine su cuenta** desde la web, y una política de privacidad que se acepte al registrarse.

## Comandos

Con el sistema en marcha:

| Quiero… | Comando |
|---|---|
| Una cuenta con tareas de ejemplo | `docker compose run --rm demo-data` |
| Ver la diferencia entre la API y el worker, segundo a segundo | `bash scripts/demo/watch-copy.sh` |
| Seguir por los tres servicios el código de un error | `bash scripts/demo/follow-code.sh 7F3A-91C2` |
| Ver los mensajes que nadie pudo procesar | `docker compose run --rm dead-letters` |
| Comprobar que todo quedó bien | `bash tests/infrastructure/check.sh` |
| Comprobar que apagar una parte no pierde nada | `bash tests/infrastructure/restart.sh` |

Los de `bash` necesitan Git Bash en Windows. Respaldar, restaurar, borrar una cuenta y cambiar las claves están en [operación](docs/operations.md). Las demás pruebas y los controles del código, en [CONTRIBUTING.md](CONTRIBUTING.md#antes-de-subir-un-cambio).

## Dónde está cada cosa

| Carpeta | Qué hay |
|---|---|
| [`api/`](api), [`worker/`](worker) y [`web/`](web) | Los servicios A, B y C, cada uno con sus pruebas |
| [`contracts/`](contracts) | Lo que se prometen: la [API](contracts/openapi.json), los [eventos](contracts/events) y los [casos del promedio](contracts/rules) que prueban los dos servicios |
| [`database/`](database) | Migraciones en SQL, una carpeta por base |
| [`infrastructure/`](infrastructure) | PostgreSQL, RabbitMQ, Nginx, el servidor Linux y el diseño en AWS |
| [`tests/`](tests) | Pruebas del sistema completo, de carga y de mutación |
| [`scripts/`](scripts) | Los controles del código y lo que se usa en la demo |
| [`docs/`](docs) | [Requisitos](docs/requirements.md), [arquitectura](docs/architecture.md), [seguridad](docs/security.md), [operación](docs/operations.md), [AWS](docs/aws.md), [decisiones](docs/adr/README.md), [glosario](docs/glossary.md) y [excepciones](docs/exceptions.md) |

El código está en inglés; los comentarios y la documentación, en español. Las convenciones están en [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

[MIT](LICENSE). La letra es Instrument Sans (SIL Open Font License 1.1) y los íconos son de Phosphor (MIT). El fondo de cubos y la ciudad se dibujaron para este proyecto. Los íconos de tecnologías de este README son de [Devicon](https://devicon.dev) (MIT) y [Simple Icons](https://simpleicons.org) (CC0), y cada marca es de su dueño. Las licencias de todo lo que va en la web están en `/licenses.txt`, con el sistema en marcha.
