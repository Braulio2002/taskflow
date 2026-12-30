# Cómo contribuir

Cómo se nombran, se ubican, se prueban y se guardan las cosas en TaskFlow. Casi todo lo revisan las herramientas de cada servicio y de `scripts/`; lo demás, quien revisa el cambio.

## Idioma

- **En inglés, el código:** nombres de archivos y carpetas, variables, tablas, rutas de la API, eventos, códigos de error, registros, nombres de pruebas y mensajes de commit.
- **En español, los comentarios** y todo lo que lee una persona: la pantalla, el CSV y la documentación.
- La API nunca envía textos para mostrar. Envía un código estable y la web lo convierte en un mensaje.
- El [glosario](docs/glossary.md) une cada término de la pantalla con su nombre en el código. Una idea tiene un solo nombre.

## Dónde va cada cosa

```text
api/                  Servicio A: cuentas, sesiones, tareas y pedidos de reporte (Node, TypeScript)
worker/               Servicio B: mantiene una copia de las tareas y arma los reportes (Python)
web/                  Servicio C: las pantallas (React)
contracts/            Lo que los servicios se prometen: OpenAPI, esquemas de los eventos y casos del promedio
database/             Migraciones SQL, una carpeta por base
infrastructure/       PostgreSQL, RabbitMQ, Nginx, tareas puntuales, el servidor Linux y el diseño en AWS
scripts/              Los controles que se corren igual en tu equipo y en CI, y lo que se usa en la demo
tests/                Pruebas del sistema completo, de las migraciones y de carga
docs/                 Requisitos, arquitectura, seguridad, operación, decisiones, glosario y excepciones
```

Una carpeta se crea con su primer archivo: no hay carpetas vacías. Tampoco hay `helpers` ni `common`. `utils/` existe solo dentro de una feature de la web, con funciones puras en archivos que dicen lo que hacen, y nunca con un `utils.ts`.

### Dentro de cada servicio

| Servicio | Estructura | Quién puede importar a quién |
|---|---|---|
| `api/` | `src/features/<feature>/{domain,application,infrastructure,presentation}`, más `src/core` y `src/shared` | `presentation` e `infrastructure` → `application` → `domain`. Los puertos comunes, como el reloj, van en `shared/application` y se implementan en `core`. `domain` y `application` no importan `core`, y `core` no importa features |
| `worker/` | `src/taskflow_worker/{domain,application,infrastructure}` | La misma regla. Tiene una sola feature, así que no lleva carpeta `features` |
| `web/` | `src/{app,features,shared,styles}` y `src/features/<feature>/{pages,components,hooks,services,model,…}`, más `src/assets`, con las imágenes, y `src/tests`, con la preparación común de las pruebas | `app` → `features` → `shared`. Solo los `services` hablan con la API |

Una feature usa otra solo a través de su `index.ts`. Cada feature guarda sus pruebas en su carpeta `tests/`.

## Nombres

| Qué | Forma | Ejemplo |
|---|---|---|
| Carpetas y archivos de TypeScript | `kebab-case`, con su papel como sufijo | `create-task.use-case.ts`, `kysely-task.repository.ts` |
| Componentes de React y sus archivos | `PascalCase` | `TaskRow.tsx` |
| Hooks | `use` + lo que hacen o entregan | `useSignOut.ts`, `useCountdown.ts` |
| Archivos y funciones de Python | `snake_case` | `apply_event.py` |
| Clases y tipos | `PascalCase` | `TaskRepository` |
| Variables y funciones de TypeScript | `camelCase`; los booleanos empiezan con `is`, `has`, `can` o `should` | `isSameOrigin` |
| Constantes | `UPPER_SNAKE_CASE` | `NAME_MAX_LENGTH` |
| Tablas y columnas | `snake_case`, tablas en plural y claves foráneas `<entidad>_id` | `tasks.user_id` |
| Índices y restricciones | `<tabla>_<qué>_idx`, `_key` si es único y `_check` si es una regla | `tasks_dates_order_check` |
| Rutas de la API | Sustantivos en plural con guiones; campos JSON en `camelCase` | `PUT /api/v1/tasks/{id}/status` |
| Eventos | `<cosa>.<participio>` | `task.status-changed` |
| Códigos de error | `UPPER_SNAKE_CASE` | `TRANSITION_NOT_ALLOWED` |
| Migraciones | `<fecha>_<verbo>_<qué>.sql` | `20261228100100_create_tasks.sql` |

```ts
// Incorrecto: nombre vago, una bandera como parámetro y el reloj leído dentro de la regla.
function process(data: Session, flag: boolean) { data.revokedAt = new Date(); }

// Correcto: dice qué hace, recibe la hora y devuelve un valor nuevo.
function revokeSession(session: Session, now: Date): Session {
  return { ...session, revokedAt: now };
}
```

## Código

- **Límites:** 400 líneas por archivo, 120 por caso de uso y 50 por función, con 4 parámetros, 3 niveles de anidamiento, complejidad ciclomática 10 y cognitiva 15.
- `domain` y `application` no leen el reloj, no crean identificadores ni usan azar: los reciben.
- Sin `any`. `unknown` solo donde entra un dato al sistema; ahí se valida una vez y pasa a un tipo concreto.
- Los avisos del linter y del compilador son errores. Para silenciar uno, una sola línea con la regla exacta y el motivo. Si relaja un control, se anota en `docs/exceptions.md`.
- Un comentario explica por qué, no qué.

### Errores

- Un error esperado del negocio tiene su clase en `domain`, con un código estable. Solo `presentation` conoce HTTP y responde con el formato de RFC 9457.
- Un error nunca se traga: se maneja, se le agrega contexto y sigue, o se registra una sola vez donde termina.

### Registros

- En JSON, con el logger de cada servicio. Nunca `console.log` ni `print`.
- `error` pide una acción, `warn` es raro pero tolerado, `info` es un hecho del negocio y `debug` es solo para desarrollo.
- Cada línea de una petición o un mensaje lleva su `correlationId`. Sin correos, títulos, tokens ni contraseñas, y sin los parámetros de la URL (`?search=…`), porque pueden llevar el título de una tarea.

## Pruebas

- Si la prueba demuestra un requisito, su nombre empieza con él: `FR-08 completing twice at once leaves one event`, o `test_fr_12_…` en Python. La lista está en [`docs/requirements.md`](docs/requirements.md).
- Una conducta por prueba: preparar, actuar, comprobar. Los datos salen de *builders* e incluyen tildes y emojis.
- Las unitarias no tocan red ni base. Usan el disco solo las que prueban un archivo, en una carpeta temporal. Las de integración usan PostgreSQL y RabbitMQ reales.
- Todo error corregido empieza con una prueba que falla.
- Cobertura mínima: 80 % de líneas y ramas, y 90 % en el código nuevo.

## Git

- `main` siempre funciona. La base se hizo directo en `main`, porque la escribió una sola persona. Desde que haya un repositorio compartido, cada cambio va en una rama corta: `feat/create-task`, `fix/report-timeout`.
- [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/) en inglés, con el requisito al pie. Un commit hace una sola cosa, compila y pasa sus pruebas. Los demás controles, como el de los enlaces de los documentos, se exigen al integrar. El formato y los refactors van aparte.

```text
feat(api): reject moves the task status does not allow

Refs: FR-08
```

- Un pull request tiene hasta 400 líneas cambiadas, sin contar archivos generados ni lockfiles.
- Nunca se guarda una clave. Si una entra, primero se cambia y después se limpia el historial.

## Antes de subir un cambio

```bash
bash scripts/check-repository.sh
```

Revisa scripts, Dockerfiles, SQL, infraestructura, workflows, enlaces, claves y fallas de seguridad en el código, con las mismas versiones que CI. Necesita Docker, Git y Bash; en Windows, Git Bash.

Si cambiaste la API o la web, dentro de su carpeta y con Node 24, desde la versión 24.11:

```bash
npm ci
npm run check
npm test
```

`check` revisa formato, tipos, linter, límites entre carpetas y código sin uso. `npm test` falla si la cobertura baja de 90 %. En la API, además, levanta un PostgreSQL y un RabbitMQ con Docker, y falla si cambiaste una ruta sin actualizar el contrato con `npm run contract`.

Si cambiaste el worker, desde la raíz y con [uv](https://docs.astral.sh/uv/):

```bash
bash worker/check.sh
uv run --directory worker --locked pytest --cov
```

`check.sh` revisa lo mismo que en los otros servicios. Las pruebas levantan un PostgreSQL y un RabbitMQ con Docker, y también construyen la imagen y la prueban.

Si cambiaste la web, recórrela también con los navegadores: `npm run test:e2e`, con el sistema en marcha. La primera vez hay que bajarlos con `npx playwright install chromium firefox webkit`; en Linux, con `--with-deps`.

Para trabajar en la web con recarga inmediata: `docker compose up --detach` y, dentro de `web/`, `npm run dev`.

Si cambiaste `package.json`, el `package-lock.json` se genera en Linux, porque npm en Windows deja fuera paquetes que la imagen necesita. Desde `api/` o `web/`:

```bash
docker run --rm --volume "${PWD}:/app" --workdir /app node:24.24.0-alpine3.25 npm install --package-lock-only
```

Sirve igual en PowerShell. En Git Bash hay que escribir antes `MSYS_NO_PATHCONV=1`, para que no cambie las rutas del contenedor.

### Pruebas del sistema completo

Se corren si cambiaste una migración, Nginx, el Compose o la forma en que un servicio se recupera. Se ejecutan con `bash`, desde la raíz:

| Prueba | Qué comprueba | Qué necesita |
|---|---|---|
| `tests/infrastructure/check.sh` | Arranque, claves, permisos, colas, puerta de entrada y registros | El sistema en marcha |
| `tests/infrastructure/commands.sh` | La cuenta de demostración, el borrado de una cuenta y su constancia | El sistema en marcha |
| `tests/infrastructure/restart.sh` | Que apagar una parte no pierda nada | El sistema en marcha. Lo apaga y lo enciende |
| `tests/infrastructure/migrations.sh` | Las migraciones de ida, de vuelta y otra vez de ida | Nada |
| `tests/infrastructure/outages.sh` | Lo mismo que `restart.sh`, pero matando y borrando con trabajo pendiente | Las imágenes construidas. Usa su propia copia |
| `tests/infrastructure/backup.sh` | Respaldar, cambiar los datos, restaurar y comparar. También un respaldo y una restauración que fallan | Las imágenes construidas. Usa su propia copia |
| `tests/infrastructure/linux.sh` | La preparación de un servidor, dentro de un Ubuntu | Nada |
| `tests/infrastructure/amazon-mq.sh` | Que las colas del diseño en AWS sean las mismas | Nada |
| `tests/infrastructure/first-start.sh` | Cuánto tarda y cuánta memoria pide el primer arranque | Un equipo sin las imágenes, para que el tiempo valga |
| `tests/mutation/run.sh` | Que las pruebas unitarias detecten errores puestos a propósito | Nada |
| `tests/load/run.sh` | Las metas de velocidad con 50 personas a la vez | Unos 15 minutos y el equipo sin otro trabajo. Usa su propia copia |

Cada copia tiene su nombre de proyecto y su puerto, y se borra al terminar. Tus datos no se tocan. Con 4 GB de memoria para Docker, corre una a la vez.

### Que las pruebas detecten errores de verdad

La cobertura dice qué líneas se ejecutan, no si alguien nota cuando están mal. Antes de una versión se corren las pruebas de mutación, que rompen el código a propósito y cuentan cuántas roturas detectan las pruebas. La meta es 70 % en `domain` y `application`.

```bash
bash tests/mutation/run.sh
```

Trabaja sobre una copia dentro de un contenedor y tarda unos cinco minutos. En la versión 1.0.0, las pruebas detectan el 81 % de los cambios en la API y el 96 % en el worker. Lo que más queda sin detectar en la API son los textos internos de los errores, y los casos de uso que solo leen, que se prueban contra una base real y no entran en esta cuenta.
