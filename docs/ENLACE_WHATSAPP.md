# El enlace para que el cliente conecte su WhatsApp solo

Panel del cliente → **Ajustes → Configuración técnica → Conexión de WhatsApp → «Conectar con un enlace»**
(solo lo ve soporte). Se escribe el número, se crea el enlace y se copia el mensaje ya escrito. El cliente lo
abre, sigue los pasos y su número queda conectado a ese servicio **con el bot apagado**. Soporte recibe un aviso
en la app cuando termina o cuando algo falla.

- Un enlace por servicio, para **un** número, vence en 72 h y sirve una vez. Crear otro anula el anterior.
- El número conserva la app del celular (coexistencia). No se llama a `/register`.
- Si algo falla, el servicio vuelve a la conexión que tenía y el mismo enlace se puede reintentar. El motivo
  técnico queda en el panel («Último intento»); el cliente solo lee qué hacer.

Código: `app/src/services/altaWhatsapp.ts` (la lógica), `app/src/server/altaWhatsapp.ts` (rutas),
`app/site/conectar-whatsapp.html` (la página), `hub/src/components/enlace-whatsapp.tsx` (el panel).
Pruebas: `cd app && npx vitest run test/altaWhatsapp.integration.test.ts`.

## Puesta en marcha (una vez)

En nuestra app de Meta (AutoVenta, `1053180323906811`). **Los tres pasos quedaron hechos el 22-dic-2026**; un
cliente nuevo solo necesita el paso 2 con su dominio:

1. *Facebook Login for Business → Configurations*: crear una de tipo **WhatsApp Embedded Signup** con token de
   usuario del sistema que **no vence**. Es `1033918019784227` («AutoVenta alta sin vencimiento»). La vieja (`1533097835392297`) da permisos de 60 días: con ella todo
   conecta, pero el bot se queda mudo a los 60 días (el panel lo avisa en rojo).
2. *Facebook Login for Business → Settings*: agregar el dominio de cada servicio en **Allowed domains for the
   JavaScript SDK** y en **Valid OAuth redirect URIs**. Están los de Depot, Competimotor y
   Mundillantas (el segundo campo lleva la página entera: `https://<dominio>/conectar-whatsapp`).
3. *WhatsApp → Configuration*: webhook propio de la app configurado, con `messages` y `smb_message_echoes`
   suscritos. El destino de cada cliente lo pone el alta (`override_callback_uri`), pero los campos se eligen acá.

En Railway, en cada servicio que vaya a dar altas (siempre con `--service`):

| Variable | Valor |
|---|---|
| `META_ALTA_APP_ID` | `1053180323906811` |
| `META_ALTA_CONFIG_ID` | `1033918019784227` |
| `META_ALTA_APP_SECRET` | la clave secreta de la app (la pega Manuel; no va en el repo ni en un chat) |

`RAILWAY_PUBLIC_DOMAIN` ya la pone Railway: de ahí sale el webhook, nunca de la petición.

## Después de conectar

1. Escribirle al número desde otro celular y ver que entra al Inbox.
2. Contestar desde el celular del negocio y ver que aparece en el panel.
3. Confirmar que la cuenta de WhatsApp tiene moneda y método de pago (sin eso las plantillas fallan con 131042).
4. Encender el bot desde el panel.

## Lo que no se ha probado

- Con un número real: todo se probó contra un Meta de mentira. **La primera vez va con un chip de prueba**, usado
  unos días en WhatsApp Business (Meta rechaza números sin actividad), nunca con el de Depot.
- La página dice los botones del celular como los nombra la guía de Meta en español; si en la prueba real se ven
  distintos, se corrigen en `conectar-whatsapp.html`.
- No trae los chats viejos ni los contactos del celular (Meta da 24 h para pedirlos; no lo hacemos).

El enlace **no** levanta un bloqueo: un número bloqueado por WhatsApp hay que desbloquearlo primero.
