# Seguridad y privacidad

Qué puede salir mal, qué lo impide, qué datos se guardan y qué riesgos se aceptan. Cada respuesta tiene una prueba o un archivo donde comprobarla.

## Amenazas y respuestas

| Amenaza | Qué lo impide | Dónde se comprueba |
|---|---|---|
| Un script malicioso roba la sesión (XSS) | Una política de contenido que solo ejecuta lo que sale de TaskFlow. El token corto está en memoria, y el que dura, en una cookie `httpOnly` que ningún script lee | `web/e2e/access.spec.ts`, `tests/infrastructure/entrance.sh` |
| Alguien copia la cookie de renovación | Cambia con cada uso y en la base solo está su hash. Si llega una ya usada, se cierra la sesión | `api/src/features/accounts/tests` |
| Adivinar contraseñas | Cinco intentos en 5 minutos por correo y dirección, más un tope por dirección en Nginx. Contraseñas de 12 caracteres o más, sin las más comunes, guardadas con argon2id | FR-01 a FR-03 |
| Saber qué correos tienen cuenta | El ingreso responde lo mismo y tarda lo mismo, exista o no | FR-02 |
| Ver o tocar lo de otra persona | Su identificador forma parte de cada consulta. Lo ajeno responde `404`, igual que lo que no existe | FR-11, `api/tests/access.integration.test.ts` |
| Un token alterado | El algoritmo está fijo, y se revisan firma, emisor, destinatario y vencimiento | `api/src/features/accounts/tests` |
| Usar la sesión desde otro sitio (CSRF) | `SameSite=Strict` y, además, las rutas que leen la cookie exigen que la petición venga del propio sitio | [ADR 0008](adr/0008-short-token-and-refresh-cookie.md) |
| Inyección en SQL, en el CSV o en una ruta de archivo | Consultas con parámetros, celdas que Excel no toma por fórmulas y nombres de archivo que solo pueden ser un identificador ya comprobado | FR-17, [ADR 0005](adr/0005-report-files-in-a-store.md) |
| Mensajes falsos en la cola | Un usuario de RabbitMQ por servicio. Ninguno puede crear colas, y cada uno publica o lee solo donde le toca | `tests/infrastructure/rabbitmq.sh` |
| Un servicio comprometido alcanza a los demás | Cada uno ve solo sus claves y entra solo a su base. Corre sin `root`, con el disco de solo lectura y sin permisos extra. La API, el worker, la base y la cola están en redes sin salida a internet; la web es la única que da a la red del equipo | NFR-08, `tests/infrastructure/check.sh` |
| Claves en el repositorio | No hay ninguna: se crean al azar en el primer arranque ([ADR 0009](adr/0009-secrets-on-first-start.md)). CI busca claves en los archivos y en todo el historial | `scripts/check-repository.sh` |
| Una dependencia con vulnerabilidades | Versiones exactas, revisión en cada cambio y escaneo de las imágenes. Lo que se tolera tiene motivo y fecha | [Excepciones](exceptions.md) |
| Agotar el sistema con pedidos | Límites por dirección y por persona, tope de tareas y de reportes, tamaño máximo de cada petición y memoria máxima por contenedor | BR-07, BR-10 |

## Riesgos aceptados

- **Un token copiado sirve hasta 15 minutos**, aunque se cierre la sesión. Anularlo antes costaría una consulta en cada petición.
- **El registro sí dice si un correo ya tiene cuenta.** Ocultarlo exige confirmar el correo, y aquí no se envían correos. Lo frena el tope por dirección.
- **Un ataque repartido entre muchas direcciones** tiene cinco intentos por cada una. Bloquear por correo dejaría que cualquiera bloquee la cuenta de otra persona.
- **La red interna de Docker va sin cifrar.** Nadie de fuera la alcanza. En un servidor, HTTPS termina en el Nginx del equipo. En AWS irían cifradas la entrada, la base y la cola. Entre el balanceador y las tareas iría HTTP, dentro de la red privada y limitado por grupos de seguridad ([diseño](aws.md#diagrama)).
- **No hay segundo factor** porque no hay cuentas de administrador. Quien opera entra por el servidor, no por la web.
- **No hubo una prueba de intrusión externa.** Hay pruebas de permisos en cada ruta, análisis del código, de dependencias y de imágenes, que no la reemplazan.

## Qué datos personales se guardan

| Dato | Para qué | Dónde está | Cuánto dura |
|---|---|---|---|
| Nombre y correo | Identificar la cuenta | Base de la API | Mientras exista la cuenta |
| Contraseña | Ingresar | Base de la API, solo su hash | Mientras exista la cuenta |
| Título y descripción de cada tarea | Es lo que la persona vino a guardar | Base de la API. El worker recibe el título, nunca la descripción | Hasta que se borra la tarea |
| Título dentro de un evento | Avisar al worker | Base de la API y la cola | Hasta que la cola lo entrega |
| Reportes, en CSV y JSON | Descargarlos | Carpeta de reportes y base de la API | 30 días |
| Mensajes que nadie pudo procesar, que pueden llevar títulos | Revisar un fallo | RabbitMQ | 7 días |
| Correo y dirección de un ingreso fallido | Limitar los intentos | Base de la API, como un seudónimo que no se puede revertir sin la clave del servidor | 1 día |
| Sesiones terminadas | Detectar una cookie copiada | Base de la API | 7 días |
| Dirección IP de cada petición | Investigar un fallo o un abuso | En un servidor, el registro de Nginx. En AWS, el de accesos del balanceador, en un bucket privado | En un servidor, unos 15 días, lo que dura la rotación de Nginx en Ubuntu. En AWS, 30 días |
| Respaldos cifrados, con cuentas y tareas | Volver atrás si se pierden los datos | Volumen de respaldos | En un servidor, 30 días, y el más nuevo siempre se conserva. Con Compose en un equipo propio no vencen: se borran a mano |
| Identificador de una cuenta borrada y la fecha, sin correo ni nombre | Repetir el borrado si se restaura un respaldo, y dejar constancia | Volumen aparte y su copia fuera del equipo | No vence |

Los registros llevan identificadores, nunca correos, títulos, contraseñas ni lo que se buscó. La excepción sería AWS: el registro de accesos del balanceador guarda la dirección completa, con lo que se buscó, y no permite quitarlo. Quedaría en un bucket privado, 30 días. La web no usa cookies de seguimiento, analítica ni servicios de terceros, así que no hace falta un aviso de cookies.

Una tarea borrada puede seguir hasta 30 días dentro de un reporte que ya se había generado: es una foto de ese momento.

## Lo que pide la Ley N.º 29733

- **Finalidad y mínimo de datos.** Solo lo de la tabla, y solo para que la aplicación funcione. No se comparte con nadie.
- **Acceso y portabilidad.** La persona ve todo lo suyo en la pantalla y baja sus tareas en CSV o JSON.
- **Rectificación.** Edita sus tareas. El nombre y el correo se corrigen a pedido.
- **Cancelación.** Se atiende a pedido, con `docker compose run --rm delete-account`. Borra la cuenta, sus sesiones, sus tareas y sus reportes en los dos servicios. Los respaldos anteriores la conservan hasta que se borran, según la tabla. Si se restaura uno, el borrado se repite con la lista de cuentas borradas, que se copia fuera del equipo junto con ellos y es la constancia de cada borrado ([operación](operations.md#borrar-una-cuenta)).
- **Consentimiento.** Antes de abrir el sistema al público faltaría publicar una política de privacidad y pedir que se acepte en el registro. Es una decisión de quien lo opere.

### Si se filtran datos

1. **Cortar.** Apagar la web (`docker compose stop web`) y conservar los registros y los volúmenes: son la evidencia.
2. **Medir.** Qué datos, de cuántas personas y desde cuándo. Los registros con `"channel":"security"` ([qué traen](operations.md#cómo-mirar-el-sistema)) llevan en cada línea su código de seguimiento. Los borrados de cuentas se buscan en [su lista](operations.md#borrar-una-cuenta), no en los registros.
3. **Cerrar la puerta.** Corregir la causa, cambiar las claves y cerrar todas las sesiones.
4. **Avisar.** A la Autoridad Nacional de Protección de Datos Personales dentro de las 48 horas, y a las personas afectadas, como pide el [reglamento de la ley](https://www.congreso.gob.pe/Docs/DGP/DIDP/files/ds_016-2024-jus.pdf).
5. **Aprender.** Escribir qué pasó, sin culpables, y agregar la prueba que lo habría detectado.
