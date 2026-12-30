# Excepciones

Los controles que se relajan, con su motivo y su fecha de revisión. Una excepción vencida se corrige o se vuelve a justificar.

| Código | Control | Dónde | Motivo | Responsable | Vence |
|---|---|---|---|---|---|
| EXC-001 | Hadolint DL3018: fijar la versión de cada paquete de Alpine | `infrastructure/tools/Dockerfile` | Alpine retira las versiones anteriores de su repositorio y la imagen dejaría de construirse. La imagen base sí está fijada por digest | Braulio | 30/06/2027 |
| EXC-002 | Squawk `require-lock-timeout` y `require-statement-timeout` | `.squawk.toml` | El rol de migraciones ya trae los dos límites, así que repetirlos en cada archivo no agrega nada | Braulio | 30/06/2027 |
| EXC-003 | Squawk `prefer-bigint-over-int` | `.squawk.toml` | Las columnas `failures` y `version` cuentan intentos y ediciones de una fila. Con `bigint`, JavaScript las recibiría como texto | Braulio | 30/06/2027 |
| EXC-004 | Hadolint DL3017: no usar `apk upgrade` | Los tres `Dockerfile` de `infrastructure/`, y los de `api/`, `web/` y `worker/` | La imagen base está fijada por digest y trae paquetes con vulnerabilidades ya corregidas en Alpine. Así llegan al construir, sin esperar a la siguiente imagen oficial. A cambio, dos construcciones en días distintos pueden traer parches distintos, y para traer uno nuevo hay que construir con `--no-cache` | Braulio | 30/06/2027 |
| EXC-005 | Trivy: cinco vulnerabilidades altas de Go dentro de `dbmate` | `.trivyignore.yaml` | No hay una versión de `dbmate` con la corrección. Son fallos al leer cabeceras HTTP, JSON o nombres de servidor maliciosos, y al pasar por un proxy HTTPS. `dbmate` solo corre al arrancar, en la red interna, y habla con nuestro PostgreSQL | Braulio | 31/01/2027 |
| EXC-006 | Semgrep `header-redefinition`: un `add_header` dentro de una ruta reemplaza los del servidor | `scripts/check-repository.sh` | La regla es anterior a `add_header_inherit merge`, que suma las cabeceras en lugar de reemplazarlas. `tests/infrastructure/entrance.sh` cuenta las siete de seguridad en la página, en un archivo, en una respuesta de la API y en una de Nginx | Braulio | 30/06/2027 |
| EXC-007 | Trivy AWS-0053: un balanceador accesible desde Internet | `infrastructure/aws/load-balancer.tf` | Es la puerta de entrada de una web pública. Detrás, los servicios y las bases no tienen dirección pública | Braulio | 30/06/2027 |
| EXC-008 | Trivy AWS-0132: cifrar con una clave propia de KMS | `infrastructure/aws/access-logs.tf` | Es el bucket de los registros del balanceador, y ALB solo sabe escribir en uno cifrado con las claves de S3. Está cifrado y es privado | Braulio | 30/06/2027 |
