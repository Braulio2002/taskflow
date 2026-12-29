# ADR 0009: Claves generadas en el primer arranque

**Estado:** aceptada · **Fecha:** 28/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El reto pide un solo comando para levantar todo y ninguna credencial escrita. Un `.env.example` con claves de ejemplo cumple lo primero, pero esas claves suelen terminar en producción.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| Claves de ejemplo en `.env.example` | Lo más común | Son conocidas por todos y casi nadie las cambia |
| Pedir que se cree un `.env` a mano | Sin claves en el repositorio | Un paso más antes de arrancar |
| **Generarlas al azar en el primer arranque** | Ninguna clave en el repositorio y ningún paso manual | Viven en volúmenes de Docker de esa máquina |

## Decisión

Un contenedor que se ejecuta una vez crea siete claves al azar y deja a cada servicio solo las suyas, en un volumen de lectura. Los servicios las leen de un archivo y no de una variable de entorno, que aparecería en `docker inspect`.

Las definiciones de RabbitMQ llevan solo el hash de las contraseñas, así que ese archivo no sirve para entrar. Al conectarse, cada servicio sí envía la suya, dentro de la red interna.

## Consecuencias

- Si se borra solo el volumen `secrets_originals`, las claves nuevas no coinciden con las que guarda PostgreSQL. Las migraciones se detienen y dicen cómo empezar de cero. Los demás volúmenes se reponen con las mismas claves.
- No protege contra quien sea `root` en el equipo. Protege contra lo más común: claves en el repositorio, en `docker inspect` o en los registros, y un servicio que lee las de otro.
- En el diseño para AWS, que no se despliega, las claves estarían en Secrets Manager. ECS las entrega como variables de entorno, así que un contenedor inicial las escribiría en un volumen de la tarea. Los servicios seguirían leyendo un archivo y su código no cambiaría.

**Evidencia:** `tests/infrastructure/check.sh`.
