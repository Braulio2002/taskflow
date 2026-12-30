# ADR 0008: Token de 15 minutos y renovación en una cookie que los scripts no leen

**Estado:** aceptada · **Fecha:** 29/12/2026 · **Responsable:** Braulio · **Revisión:** 30/06/2027

## Contexto

El reto pide JWT. Un JWT no se puede anular: sirve hasta que vence. Si dura mucho, uno robado sirve mucho tiempo; si dura poco, la persona tendría que ingresar a cada rato (FR-04).

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| JWT de varios días en `localStorage` | Lo más simple | Cualquier script de la página lo lee, y cerrar sesión no lo anula |
| Una cookie de sesión, consultada en cada petición | Se anula al instante | Una consulta más por petición, y la API ya no se prueba con un `Bearer` |
| **JWT corto en memoria, y un segundo token en una cookie `httpOnly`** | Lo que dura no lo puede leer ningún script, y se anula | Hay que renovar, y un JWT copiado sirve hasta 15 minutos |

## Decisión

- **Token de acceso:** un JWT de 15 minutos. La web lo tiene solo en memoria.
- **Token de renovación:** 30 días, al azar, en una cookie `httpOnly`, `SameSite=Strict` y limitada a `/api/v1/sessions`. En la base se guarda su hash.
- **Rotación:** cada renovación entrega un token nuevo y gasta el anterior. Si llega uno gastado, alguien pudo copiarlo, y la sesión se cierra para los dos.
- **Margen de 30 segundos:** al recargar dos veces seguidas, la segunda petición sale con el token anterior. Dentro de ese margen se acepta y también recibe una cookie nueva.
- **Otro sitio no puede usar la cookie:** las rutas que la leen exigen `Sec-Fetch-Site: same-origin` o el `Origin` propio, además de `SameSite`.
- **Contraseñas:** argon2id. Si el correo no existe se calcula igual contra un hash señuelo, para que la demora no delate quién tiene cuenta (FR-02).
- **Intentos:** cinco fallos en 5 minutos por correo y dirección (FR-03). Se guarda un HMAC de los dos, no los datos.

## Consecuencias

- Cerrar sesión impide renovarla, pero un token de acceso copiado antes sirve hasta vencer. Es el costo aceptado, y FR-04 lo dice.
- Dentro del margen, quien haya copiado la cookie también puede renovar. Se acepta 30 segundos porque sin él dos pestañas cerrarían la sesión de una persona que no hizo nada raro.
- El límite es por correo **y** dirección, para que nadie pueda bloquear la cuenta de otra persona. A cambio, un ataque repartido entre muchas direcciones no lo frena ningún límite: tiene cinco intentos por cada una. Se acepta, y lo que protege ahí es la contraseña: 12 caracteres como mínimo, una lista de comunes que no se aceptan y el costo de argon2id. El tope de Nginx es para otra cosa: que una sola dirección no pruebe muchos correos ni ocupe el procesador.
- Detrás de un proxy, todas las personas llegan a Nginx con la dirección del proxy y compartirían los límites. Por eso se declara con `set_real_ip_from`. Lo hace el instalador del servidor junto con HTTPS ([ADR 0013](0013-linux-server.md)), y confía solo en el proxy propio.
- La cookie lleva `Secure` cuando `TASKFLOW_PUBLIC_URL` empieza con `https:`. En `localhost` no, porque ahí no hay HTTPS.

**Evidencia:** `api/src/features/accounts/tests`, `web/e2e/access.spec.ts` y `tests/infrastructure/entrance.sh`.
