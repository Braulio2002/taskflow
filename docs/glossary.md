# Glosario

La pantalla está en español y el código en inglés. Esta tabla une los dos, para que cada idea se llame siempre igual.

| En la pantalla | En el código | Qué significa |
|---|---|---|
| Persona, tu cuenta | `user` | Quien se registra. Solo ve lo suyo |
| Sesión | `session` | Desde que ingresa hasta que cierra sesión o pasan 30 días |
| Tarea | `task` | Algo por hacer, con título, descripción y estado |
| Pendiente | `pending` | Creada y sin empezar |
| En curso | `in_progress` | Empezada |
| Completada | `completed` | Terminada |
| Empezar | `start` | De pendiente a en curso |
| Volver a pendientes | `return to pending` | De en curso a pendiente. Borra la fecha de inicio |
| Completar | `complete` | De en curso a completada |
| Reabrir, Deshacer | `reopen` | De completada a en curso. Borra la fecha de fin |
| Espera | `elapsed time` | Desde que se creó, mientras sigue pendiente |
| Lleva | `elapsed time` | Desde que se empezó, mientras sigue en curso |
| Tardó | `resolution time` | Desde que se creó hasta que se completó |
| Tu promedio | `average resolution` | Promedio de `resolution time` de las completadas |
| Reporte | `report` | Foto de las tareas en un momento, con cifras y archivo |
| Generando, listo, falló | `in_progress`, `ready`, `failed` | En qué va un reporte. A los 30 segundos sin respuesta cuenta como fallido |
| Cambiaste N tareas después | `changed tasks` | Tareas distintas que cambiaron después del reporte |
| Código del error (`7F3A-91C2`) | `correlationId` | Inicio del identificador que une todo lo que pasó con esa acción. Es un UUID v4: en un v7 el inicio es la hora y se repetiría |

## Palabras que solo existen por dentro

| En el código | Qué significa |
|---|---|
| `event` | Un hecho que ya pasó y que un servicio le cuenta a otro, como `task.created` |
| `outbox` | Tabla donde el evento se guarda junto con el cambio. Cuando la cola lo recibe, se borra su contenido y queda el registro |
| `turn` | El derecho a publicar eventos, que tiene una sola copia de la API a la vez |
| `sequence` | Número de cada evento de una persona: 1, 2, 3… Un salto significa que falta uno |
| `owner` | La misma persona, vista desde el worker. Solo conoce su identificador |
| `task copy` | Lo que el worker guarda de cada tarea para calcular sin preguntarle a la API |
| `snapshot` | Copia completa de las tareas, que la API envía cuando al worker le falta un evento |
| `dead letter` | Mensaje que no se pudo procesar. Queda apartado hasta 7 días para revisarlo. Si se juntan más de 64 MB, se borran antes los más antiguos |
