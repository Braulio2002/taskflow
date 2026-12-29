# Requisitos

Cada requisito tiene un código. La prueba que lo demuestra empieza con él y los commits lo citan, así que se puede buscar `FR-08` y encontrar la regla, el código y su prueba. En Python el código va dentro del nombre de la función, sin guiones: `test_fr_12_…`. Las pruebas técnicas, como las de los registros, no llevan código.

## Problema y alcance

Una persona necesita saber qué tiene en curso, qué sigue y cuánto se demora.

**Fuera, a propósito:** equipos y tareas compartidas, recuperar la contraseña por correo, modo oscuro, otros idiomas, app móvil nativa, un botón para eliminar la cuenta y un despliegue real en AWS. Quien quiera eliminar su cuenta lo solicita. El worker ya borra lo suyo al recibir `account.deleted`; el procedimiento que borra la cuenta en la API y envía ese aviso se escribe en la fase 6.

## Requisitos funcionales

| Código | La API y el worker | La web |
|---|---|---|
| FR-01 Registro | Con nombre, correo válido y contraseña de 12 a 128 caracteres crea la cuenta y abre sesión. Rechaza las contraseñas más comunes, como `123456789012` | Cada campo muestra su error |
| FR-02 Ingreso | Mismo mensaje y mismo tiempo, exista o no el correo | Conserva el correo escrito |
| FR-03 Intentos | Al sexto fallo en 5 minutos responde `429` con `Retry-After` | Dice cuántos minutos faltan |
| FR-04 Sesión | Cerrar sesión impide renovarla. Un token ya emitido vence solo, en 15 minutos como máximo. Recargar dos veces seguidas no cierra la sesión | Se renueva sin que se note. Si vence, ingresa y vuelve a la misma página |
| FR-05 Crear | Repetir el mismo envío no duplica la tarea | Un fallo conserva lo escrito |
| FR-06 Listar y buscar | Entrega las de un estado, de la más nueva a la más antigua, por páginas. Busca por título sin importar tildes ni mayúsculas. La ñ sí cuenta: «ano» no encuentra «año» | Pide una lista por estado, cada una con su total y su «Ver más» |
| FR-07 Detalle | Entrega las fechas y la versión | «Espera», «Lleva» o «Tardó», y «Tu promedio» |
| FR-08 Cambiar estado | Solo empezar, volver a pendientes, completar y reabrir; lo demás responde `409`. Pedir el estado que ya tiene responde `200` sin efecto | «Deshacer» y «Reintentar» funcionan |
| FR-09 Editar | Si la versión enviada no es la actual responde `409` y no pisa el cambio ajeno. Si el texto ya es el mismo responde `200`: era un reintento | Avisa y conserva el texto. Envía la versión que tenía la tarea al abrir el editor |
| FR-10 Eliminar | Borra la fila y deja de contar en los reportes siguientes | Pide confirmación |
| FR-11 Aislamiento | Lo ajeno responde `404`, igual que si no existiera | Muestra «Esta página no existe» |
| FR-12 Cola caída | Se sigue trabajando. Al volver, la copia del worker queda igual a las tareas de la API | No se nota |
| FR-13 Pedir reporte | Responde `202`. Mientras haya uno en marcha devuelve ese mismo | Muestra los pasos con su hora |
| FR-14 Cálculo | Cuenta por estado y promedia el tiempo de resolución | Anillo, leyenda y demoras |
| FR-15 Sin respuesta | A los 30 segundos figura como fallido y se puede pedir otro | Muestra el código y «Generar otra vez» |
| FR-16 Desactualizado | Informa cuántas tareas cambiaron después | «Cambiaste 2 tareas después de este reporte» |
| FR-17 Descarga | CSV con tildes correctas, en columnas en Excel de Perú, y `=1+1` no se ejecuta como fórmula | Avisa si falla y deja reintentar |
| FR-18 Estados | Sin la API o sin su base, la respuesta es `503` con su código y `Retry-After` | Toda vista con datos tiene carga, vacío, error con código y éxito |
| FR-19 Arranque | Desde un clon limpio, un solo comando deja todo funcionando | Responde en el puerto 8080 |

## Reglas de negocio

| Código | Regla | Ejemplo |
|---|---|---|
| BR-01 | Transiciones: pendiente → en curso → completada; en curso → pendiente; completada → en curso | Una pendiente no se puede completar sin empezarla |
| BR-02 | Volver a pendientes borra la fecha de inicio. Reabrir borra la de fin y conserva la de inicio | |
| BR-03 | El tiempo de resolución va desde que se crea hasta que se completa. Al completar de nuevo se cuenta desde la creación | Creada el lunes a las 9:00 y completada el martes a las 11:00: 26 h |
| BR-04 | Título de 1 a 120 caracteres, descripción hasta 2000, nombre hasta 80 puntos de código y páginas de hasta 100 tareas. En el título y la descripción un emoji cuenta como un carácter, pero ocupa más: hay un segundo límite de 200 y 4000 puntos de código. Pasarse de cualquiera responde `422` | «👩‍🚀» cuenta 1 y ocupa 3: entran 66 |
| BR-05 | El reporte muestra las 20 que más tardaron. El CSV las trae todas | |
| BR-06 | Una tarea cambió después del reporte si se creó, se borró, cambió de estado o de título. La descripción no cuenta porque el reporte no la usa, así que editarla no genera un evento | Editar solo la descripción no lo desactualiza |
| BR-07 | Cada persona tiene como máximo un reporte en marcha | |
| BR-08 | El promedio se calcula en milisegundos y se entrega en segundos enteros, redondeado hacia abajo. Sin tareas completadas no hay promedio | 1.5 s y 2.5 s dan 2 s |
| BR-09 | Las fechas de una tarea nunca retroceden. Si el reloj se atrasa, se usa la fecha del paso anterior | Creada a las 9:00:05 y empezada con el reloj en 9:00:03: queda 9:00:05 |
| BR-10 | Cada persona tiene como máximo 20 000 tareas, para que una sola cuenta no agote al worker. Al llegar, eliminar una deja crear otra | La 20 001 responde `409` |

## Requisitos no funcionales

| Código | Qué | Meta | Cómo se mide |
|---|---|---|---|
| NFR-01 | Lectura de tareas | p95 < 200 ms con 50 usuarios a la vez y 10 000 tareas en una cuenta | k6 |
| NFR-02 | Escritura | p95 < 300 ms en la misma carga | k6 |
| NFR-03 | Reporte | p95 < 5 s desde pedirlo hasta verlo | k6 |
| NFR-04 | Diferencia entre la copia y la API | 0 tareas, como máximo 30 s después de que vuelva una cola caída por 60 s | Prueba de fallos |
| NFR-05 | Carga inicial de la web | < 150 kB de JavaScript comprimido, LCP < 2.5 s, CLS < 0.1 | size-limit y Lighthouse, en móvil. CI repite la carga con la red lenta aplicada de verdad, con un tope de 4 s para que no empeore |
| NFR-06 | Accesibilidad | WCAG 2.2 AA | axe y recorrido con teclado |
| NFR-07 | Primer arranque en un equipo limpio | Menos de 5 minutos y menos de 2 GB de memoria, en Intel y en ARM | CI, sin caché |
| NFR-08 | Aislamiento entre servicios | Cada uno lee solo sus claves y entra solo a su base y a sus colas | `tests/infrastructure/check.sh` |

CI comprueba en cada cambio el peso de la web (NFR-05), la accesibilidad (NFR-06), el aislamiento (NFR-08) y la parte del worker en NFR-03 y NFR-04. Las demás son metas y se miden en la fase 4, igual que esas dos con el sistema completo. El README publica solo lo que se midió, con la fecha y el equipo.
