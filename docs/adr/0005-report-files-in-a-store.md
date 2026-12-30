# ADR 0005: El archivo del reporte va a un almacén, y por la cola viaja su identificador

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El worker genera un CSV y un JSON con todas las tareas de una persona, y la API los entrega. Con 10 000 tareas, el CSV pesa más de 1 MB. Los dos servicios no comparten ni el código ni la base.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| El archivo dentro del mensaje | Sin nada que compartir | Una cola llena de archivos se queda sin lugar para los eventos |
| Guardarlo en la base de la API | Se respalda junto con lo demás | Una base es un lugar caro para archivos que duran 30 días y se pueden generar otra vez |
| La API se lo pide al worker por HTTP | Sin carpeta compartida | El worker tendría que atender peticiones, y sin él no se podría descargar nada |
| **Un almacén que uno escribe y el otro lee** | Cada mensaje sigue siendo chico, y la descarga no depende del worker | Los dos servicios se tienen que poner de acuerdo en el nombre y en los permisos |

## Decisión

En Compose, el almacén es un volumen. En AWS sería un bucket de S3. La respuesta del worker trae las cifras de la pantalla y el identificador del reporte, no el archivo.

- **El nombre sale solo del identificador del reporte**, `{id}.csv` y `{id}.json`. La API arma la ruta con el identificador que ya comprobó que es de esa persona, nunca con un texto que haya llegado por la red o por la cola.
- **Todo o nada.** El worker escribe con otro nombre en la misma carpeta y cambia el nombre cuando los dos archivos están completos. La API nunca ve uno a medias.
- **Primero los archivos, después el aviso.** El worker escribe, publica la respuesta y espera su confirmación, guarda el número y recién entonces confirma el pedido. Si muere en el medio, el pedido vuelve. Si no venció, escribe otra vez los archivos y repite la respuesta, que la API reconoce ([ADR 0003](0003-numbered-task-copy.md)). Si ya pasaron los 30 segundos, no genera ni contesta nada: la API ya lo muestra como fallido, y los archivos que hubieran quedado se borran a los 30 días o con la cuenta.
- **Cada archivo tiene dueño antes de existir.** El worker anota de quién será el reporte en una transacción propia, y después lo escribe. Así, aunque se corte en el medio, al borrar la cuenta se borran también sus archivos.
- **El worker escribe y la API solo lee.** La carpeta es del worker (`10001`), con un grupo común (`2000`) y permisos `2750`; los archivos quedan en `640`. La API la monta en modo de solo lectura y no sigue enlaces (`O_NOFOLLOW`). Si el worker no puede escribir en ella, no arranca: parecería sano mientras falla cada reporte.
- **Duran 30 días**, igual que la fila del reporte. Cada servicio borra lo suyo al arrancar y cada 24 horas. Si falta un archivo, la API responde `410` y la web ofrece generar otro.

## Consecuencias

- Con los dos servicios en máquinas distintas, el volumen no alcanza: hace falta el adaptador de S3. Es una clase nueva en cada servicio, detrás del puerto que ya existe, y no está escrita.
- El respaldo no incluye esta carpeta: un reporte es una foto que se puede volver a generar.
- La carpeta no tiene una cuota por persona. Con uso normal un reporte pesa unos kilobytes, pero quien pida 30 por hora con 10 000 tareas deja unos 2.5 GB por día. Hoy solo se borran por antigüedad. Si llegara a pasar, bastaría con conservar los 20 últimos de cada persona, que son los que la API muestra.
- La API no comprueba el contenido del archivo que entrega. Se apoya en que nadie más que el worker puede escribir en esa carpeta.
- Un reporte listo puede quedar sin archivos. Hacen falta dos fallas seguidas: el worker muere justo después de avisar, y al que repite el pedido se le cae la base mientras escribe. Como ya no sabe si la cuenta existe, borra lo que escribió, y la descarga responde `410`. Se prefiere eso a dejar los archivos de una cuenta borrada.

**Evidencia:** `tests/infrastructure/reports.sh` recorre todo, de pedir el reporte a bajar su archivo, y comprueba los permisos. `api/src/features/reports/tests/reports.integration.test.ts` prueba la descarga, un archivo que falta y los enlaces. `worker/tests/integration/test_reports.py` y `worker/tests/integration/test_image.py` prueban el corte entre publicar y guardar, el dueño de un pedido a medias y la carpeta que no se puede escribir.
