# Plan maestro — checklist del bot v3 (Depot Tire) + reunión del 24-dic-2026

> Fuentes: el PDF «Reunión con Manuel: checklist del bot» (Joaquín, 22-dic-2026, 10 secciones) y la
> reunión Manuel–Joaquín del 24-dic-2026 (https://fathom.video/calls/947008411).
> Siete sprints de trabajo, **todos a la vez**, cada uno en su sesión y su PR contra `main`. Ninguno
> depende de otro. La sesión que coordina revisa, integra, reconstruye el panel y publica.

---

## PARTE A — reglas comunes (valen para todos los sprints)

1. **Worktree propio.** `cd ~/AutoVenta && git fetch -q && git worktree add ~/AutoVenta-wt-v3-<slug> -b <rama> origin/main`.
   El checkout `~/AutoVenta` tiene cambios sin commitear de otra sesión: no lo toques. Enlaza las
   dependencias en vez de reinstalar: `ln -s ~/AutoVenta/app/node_modules app/node_modules` y lo mismo en
   `hub/`; copia `~/AutoVenta/app/.env.sim*` a tu `app/`. **No uses `npm ci`** con `node_modules` enlazado.
2. **Lee primero** `CLAUDE.md` y `docs/COMO-ARREGLAR-EL-BOT.md`. Ojo: `CLAUDE.md` dice que el número de
   Depot está bloqueado; ya no (se reconectó el 22-dic-2026, WABA nueva). El número es frágil: nada de este
   plan manda WhatsApp reales ni escribe en una base de producción.
3. **Solo tus archivos.** Cada sprint lista `Archivos permitidos` y `Prohibido`. Si necesitas algo de un
   archivo prohibido, resuélvelo en uno tuyo (archivo nuevo, parámetro opcional) y dilo en el PR.
4. **Archivos calientes, regla fija:**
   - `app/src/server/admin.ts` (3.810 líneas): tus rutas nuevas van en un archivo nuevo
     `app/src/server/rutas/<slug>.ts` que exporta `registrar(router)`; en `admin.ts` solo agregas el
     `import` y **una línea** `registrar…(router)` justo después de `router.use(registrarCambioDelPanel)`.
     Cambiar una ruta que ya existe solo si tu sprint la tiene permitida «solo …».
   - `hub/src/store.ts`, `hub/src/data/realSource.ts`, `source.ts`, `mock/mockSource.ts`: no se tocan.
     Los datos nuevos del panel van en un módulo propio `hub/src/data/<slug>.ts` con su `fetch`, como
     ya hacen `hub/src/data/paraCerrar.ts` y `hub/src/data/avisos.ts`.
   - `hub/src/data/types.ts`: solo agregar campos **opcionales** al final de una interfaz, si el sprint lo permite.
   - `app/site/admin/**` (el panel compilado): **no lo commitees**. Corre `cd hub && npm run build` para
     comprobar que compila y después `git checkout -- app/site/admin && git clean -fdq app/site/admin`.
     El panel se reconstruye una sola vez al integrar.
   - `BITACORA.md`: una entrada tuya arriba del todo (fecha, cliente, qué, por qué, pruebas). El
     conflicto con otros sprints lo resuelve quien integra.
   - `hub/src/data/version.ts`: no se toca.
   - Migraciones: usa **solo** el número que te tocó (abajo). Aditivas, con `if not exists`.
5. **Un solo código para tres clientes** (Depot, Competimotor, Mundillantas). Nada de `if depot`: lo que
   cambia por cliente va en `negocio/negocios/<id>.ts` o `negocio/politicas/<id>.ts`, o en un ajuste del
   panel. Lo de este plan es para todos salvo que el sprint diga otra cosa.
6. **Pruebas, sin colgarse.** Servidores y simulador SIEMPRE con `run_in_background`. Cada prueba con
   tope: `timeout 600 npx vitest run <archivos>`, `timeout 300 npm run sim:humo`. Solo los tests de lo
   tocado más los obligatorios; no repitas corridas. Si algo pasa de 10 min, mátalo y sigue. Simulador
   con base y puerto propios: `--db autoventa_sim_v3_<slug> --puerto <tu puerto>`; para el panel,
   `node scripts/sim/sim.mjs --stub --sin-prod …` y abre `http://localhost:<puerto-bot>/admin/`.
   Si tocaste el bot (`app/src`), corre las cuatro de `CLAUDE.md` («Después de tocar el bot»). Un fallo
   que ya está en `origin/main` no es tuyo: dilo en el PR y sigue.
7. **Terminado** = prueba que falla sin el cambio + `cd app && npm run typecheck` + `cd hub && npm run typecheck`
   en verde + lo viste funcionar (simulador o panel local, con captura o salida pegada en el PR).
8. **Entrega:** commit, `git push -u origin <rama>`, `gh pr create --base main` con: qué R-xx entrega, cómo
   se probó, qué no se pudo probar. **No mergees.** Termina tu turno con el número del PR y tres líneas.
   Commits terminan con `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` y el PR con
   `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
9. **Textos del panel y del bot:** español de Ecuador, de usted al cliente, cortos. Sin «¿»/«¡» solo en
   borradores de Manuel; el bot sí escribe con ortografía normal.

### Vocabulario decidido (no inventes otro)

| Cosa | Nombre | Dónde |
|---|---|---|
| Quién escribió un mensaje desde el panel | `messages.metadata->>'autor'` (ya se guarda; `author_kind` `owner`/`advisor`) | `admin.ts:2474` |
| Mensaje del celular del local (eco) | sin `autor` → se muestra «Asesor» a secas; en reportes «Celular del local» | — |
| Intentos de seguimiento | salientes del ciclo con `author_kind is distinct from 'bot'` y `type <> 'note'` | — |
| Columna «Escogió sucursal» | **derivada**, no es una etapa nueva en la base: `stage = 'seguimiento_venta'` (o `cotizacion_enviada` con local elegido) y `visit_date is null` | S2 |
| «Seguimiento hasta venta» | `stage = 'seguimiento_venta'` con `visit_date` y local | S2 |
| «Necesita asesor» | conversación abierta con pedido de asesor sin atender (`human_requested_at`/aviso `human_request` pendiente, o `assigned_to='human'` sin saliente humano posterior) — usa lo que ya calcula el backend, no leas textos | S2 |
| Reactivación (lista para asesores) | ruta `GET /api/hub/reactivacion` | S2 |
| Reactivación automática (bot) | ajuste `settings.reactivacion_automatica`, plantilla `reactivacion_cliente_v1` | S6 |
| Prueba par/impar | último dígito del teléfono; par = variante A (actual), impar = variante B | S5, S6 |
| Migraciones | S1 `046`, S2 `047`, S3 `048`, S4 `049`, S5 `050`, S6 `051`, S7 `052` (solo si hace falta) | — |
| Puertos del simulador | S1 4410 · S2 4420 · S3 4430 · S4 4440 · S5 4450 · S6 4460… usa 4470 (4460 lo ocupa otra demo) · S7 4480 | — |

---

## PARTE B — lista maestra de requisitos

**Chat del asesor**
- R-01 En cada mensaje del negocio el chat dice «Asesor Noemi» (nombre de quien escribió desde el panel); el bot sigue como «Bot»; lo del celular, «Asesor». → **S1**
- R-02 Con el bot en pausa, el interruptor dice quién contesta («Contesta Noemi»). → **S1**
- R-03 Botón «Mandar otra cotización» en la cabecera del chat, junto a «Ofrecer descuento» y «Cerrar ticket»: abre el cotizador ahí mismo con la medida del cliente puesta, manda la cotización al chat, sale con el nombre del asesor, precio de cliente final, y actualiza el valor cotizado del ticket. → **S1**
- R-04 Desde el «+» del chat se puede mandar la ubicación de una sucursal (pin de WhatsApp con nombre y dirección). → **S1**
- R-05 Con la ventana de 24 h cerrada la hoja de la plantilla dice a nombre de quién sale. → **S1**

**Pipeline y Reactivación**
- R-06 El pipeline abre en el mes en curso; los abiertos de meses anteriores que no compraron se ven en la pestaña Reactivación, no en el tablero. → **S2**
- R-07 Filtros: fecha, monto, medida, sucursal, días sin respuesta. → **S2**
- R-08 Cada tarjeta: nombre, celular, medida, monto e «N intentos» (solo cuenta lo que escribió un asesor). → **S2**
- R-09 Columna «Escogió sucursal» partida por local (Cumbayá / Quito Sur; sale de los locales del negocio; con un solo local no se parte) y «Seguimiento hasta venta» solo con día y sucursal confirmados. Los tickets actuales sin día caen solos en «Escogió sucursal» (es derivada). → **S2**
- R-10 Sección «Necesita asesor» arriba del tablero. → **S2**
- R-11 Pestaña «Reactivación»: clientes con cotización enviada, local elegido o fecha confirmada que no compraron; arriba «Por recuperar $» y «Recuperado en el mes»; filtro/orden por fecha y monto; botón «Enviar plantilla» (la que ya existe, `retomar_venta_v1`); al terminar: Compró / Compró en otro lado / No le interesa / Número equivocado. → **S2**

**Calendario «Para cerrar»**
- R-12 Entra todo cliente que confirmó día, aunque falte medida, marca o modelo. → **S3**
- R-13 Si falta, la tarjeta dice «Confirmar modelo y llanta por la que se va a acercar» y en el calendario «Falta llanta»; sin valor muestra «sin valor aún». → **S3**

**Avisos**
- R-14 Quien tiene la app activada recibe TODO por la app y nada por WhatsApp. Interruptor aparte en Ajustes → Avisos, apagado al llegar: «No mandar avisos por WhatsApp a nadie» (muestra quién no tiene la app). → **S4**
- R-15 «Necesita asesor»: al momento, a los asesores de la sucursal del cliente; sin sucursal, a todos. Cuando uno entra al chat se retira del resto. Si nadie entra en 10 min, suena una vez más. → **S4**
- R-16 «Tu cliente respondió»: solo al asesor que le escribió. → **S4**
- R-17 «Cliente confirmó día»: a los asesores de esa sucursal, con día, medida y monto. → **S4**
- R-18 Resumen de las 8:30, uno por sucursal: quién viene hoy, quién «podría venir» (cotización sin día) y cuántos siguen con 0 intentos. → **S4**
- R-19 No se avisa uno por uno por chats nuevos, cotizaciones enviadas, cambios de etapa ni ventas (quedan en el historial de Avisos). Varios mensajes seguidos del cliente suenan una vez. → **S4**

**Bot**
- R-20 Saludo en un solo mensaje, con buenos días/tardes/noches según la hora de Ecuador y 2–3 versiones que rotan. → **S5**
- R-21 Cliente que ya había escrito: no se vuelve a presentar («qué gusto saludarle de nuevo…»). → **S5**
- R-22 Si el primer mensaje trae la medida: saluda y manda de una la imagen con opciones y precios, con UNA pregunta (uso, o «¿para qué carro es?»); medida incompleta: pregunta cuál de las dos; sin stock: pregunta el carro para buscar otra medida. → **S5**
- R-23 Entiende la medida como la escriba el cliente y la devuelve bien escrita; si preguntan si es un bot dice la verdad y ofrece un asesor (comprobar que ya pasa; prueba que lo fije). → **S5**
- R-24 Prueba par/impar del mensaje que acompaña la cotización: pares el actual, impares uno corto (solo lo necesario); queda medible (`metadata.variante`). → **S5**
- R-25 Sin stock en la medida: ofrece la talla de al lado (una más ancha o una más angosta, equivalente de verdad) explicando en una frase qué cambia. → **S5**
- R-26 Llamada entrante al número del bot: contesta por chat «le atiendo por aquí; si prefiere llamar, este es el número de la sucursal…». → **S5**

**Reactivación automática**
- R-27 El bot manda solo una plantilla a clientes viejos que cotizaron y no compraron; prueba por último dígito del teléfono: 2 semanas / 1 mes / 2 meses; tope diario bajo; respeta bajas y pausa por Meta; **apagado al llegar**, se prende en el panel. → **S6**

**Métricas y comisión**
- R-28 Métricas muestra «Ventas por asesor» (ventas y monto por nombre) y «Bot solo». → **S7**
- R-29 La venta se le cuenta al asesor aunque haya escrito una sola vez (hoy eso es «Bot solo»). → **S7**
- R-30 «Detalle para comisiones»: cliente, celular en factura (Sí/Falta), qué hizo el asesor (Seguimiento / Reactivación / Necesita asesor), asesor, venta, «Cuenta / No cuenta»; botón «Descargar mes» (CSV). Sin celular en la factura, no cuenta. → **S7**

**Cierre**
- R-31 Todo integrado en `main`, panel reconstruido, las cuatro comprobaciones del bot en verde, producción sirviendo la versión nueva en los tres servicios. → **SF**

Fuera de alcance (decidido): quitar el número de factura a Competimotor (es lo que comprueba la venta);
una etapa nueva en la base para «Escogió sucursal» (el clasificador y el bot no cambian); cambiar de número.

---

## SPRINT 1 — asesor con nombre

**Empieza por aquí:** renombra esta sesión a «Sprint 1 — asesor con nombre».
**Rama:** `feat/v3-asesor-con-nombre` · **Entrega:** R-01…R-05 · **Puerto:** 4410

Hoy `hub/src/components/chat.tsx:18` pinta «Asesor» para todo saliente que no es del bot, aunque el
servidor ya manda `metadata.autor` (`admin.ts:2474`, `hubData.ts:423`). La cabecera del ticket
(`hub/src/screens/TicketDetail.tsx:177`) tiene «Ofrecer descuento» y «Cerrar ticket»; el cotizador del
chat vive en `hub/src/components/adjuntar.tsx` (hojas «Enviar opciones», «Enviar cotización»).

**Archivos permitidos:** `hub/src/components/chat.tsx`, `hub/src/components/adjuntar.tsx`,
`hub/src/screens/TicketDetail.tsx`, nuevo `hub/src/data/chatDelAsesor.ts`, nuevo
`app/src/server/rutas/chatDelAsesor.ts` (+ la línea en `admin.ts`), tests nuevos.
**Prohibido:** `Pipeline.tsx`, `ParaCerrar.tsx`, `comprobables.tsx`, `Dashboard.tsx`, `advisorNotifications.ts`, `hubData.ts`.

Pasos: (1) «Asesor <autor>» cuando `metadata.autor` existe y no es «clave admin». (2) Etiqueta del
interruptor con el nombre del último autor humano. (3) Botón de cabecera que abre la hoja de cotización
que ya existe con la medida del ticket precargada; comprueba que la ruta que manda la cotización del
panel ya guarda `autor` y actualiza la cotización vigente del ticket (si no, arréglalo en tu ruta nueva,
sin tocar la existente). (4) Ruta nueva `POST /api/hub/tickets/:id/ubicacion` `{ local }` que manda un
mensaje `location` de WhatsApp con los datos de `business.stores` y lo guarda con `autor`; entrada en el
menú «+». (5) Texto «Saldrá a nombre de <usuario>» en la hoja de plantilla.
**Aceptación:** test del componente o de la función de etiqueta; test de la ruta de ubicación contra la
Graph de mentira; captura del chat local con «Asesor <nombre>» y el botón nuevo.

## SPRINT 2 — pipeline y reactivación

**Empieza por aquí:** renombra esta sesión a «Sprint 2 — pipeline y reactivación».
**Rama:** `feat/v3-pipeline-reactivacion` · **Entrega:** R-06…R-11 · **Puerto:** 4420

`hub/src/screens/Pipeline.tsx` ya tiene selector de mes (`:404-439`) y parte el tablero en dentro/fuera
de 24 h. Las etapas son las de `hub/src/data/types.ts:55-100`. No hay nada llamado Reactivación.

**Archivos permitidos:** `hub/src/screens/Pipeline.tsx`, nuevo `hub/src/screens/Reactivacion.tsx`,
`hub/src/App.tsx` (**solo** la entrada de navegación y la ruta de la pantalla nueva), `hub/src/router.ts`
si hace falta, nuevo `hub/src/data/reactivacion.ts`, nuevo `app/src/services/reactivacion.ts`, nuevo
`app/src/server/rutas/reactivacion.ts` (+ línea en `admin.ts`), `app/src/services/hubData.ts` (**solo**
agregar al ticket los campos opcionales `intentos`, `diasSinRespuesta`, `necesitaAsesor`),
`hub/src/data/types.ts` (**solo** esos tres campos opcionales en `Ticket`), tests nuevos.
**Prohibido:** `chat.tsx`, `TicketDetail.tsx`, `ParaCerrar*`, `paraCerrar.ts`, `comprobables.tsx`, `advisorNotifications.ts`, `followUps*.ts`.

Decisiones: «Escogió sucursal» es una columna derivada (ver vocabulario), partida por los locales del
negocio; mover una tarjeta a mano sigue usando las etapas reales. Reactivación lee: conversaciones
abiertas (o cerradas sin venta en los últimos 90 días) de meses anteriores con cotización, local o fecha,
sin factura en el cruce (`cruceVigente()` de `ventasConfirmadas.ts`, solo lectura). «Enviar plantilla»
reutiliza la ruta que ya existe de `retomar_venta_v1`; los cuatro cierres reutilizan la ruta de cerrar
ticket con su nota. «Recuperado en el mes» = ventas del cruce cuyo ticket pasó por Reactivación.
**Aceptación:** tests del servicio (quién entra y quién no, total por recuperar) con Postgres local o
función pura; captura del tablero con filtros, «Necesita asesor», la columna partida y la pestaña nueva.

## SPRINT 3 — calendario con día

**Empieza por aquí:** renombra esta sesión a «Sprint 3 — calendario con día».
**Rama:** `feat/v3-calendario-con-dia` · **Entrega:** R-12, R-13 · **Puerto:** 4430

`app/src/services/paraCerrar.ts` `leerParaCerrar` hace `join lateral` contra `quotes`: sin cotización no
hay fila, así que quien dio día y no eligió llanta no sale (le pasó a Joaquín con un cliente).

**Archivos permitidos:** `app/src/domain/paraCerrar.ts`, `app/src/services/paraCerrar.ts`,
`hub/src/screens/ParaCerrar.tsx`, `hub/src/data/paraCerrar.ts`, sus tests.
**Prohibido:** `Pipeline.tsx`, `hubData.ts`, `llegada.ts` (la curva no cambia), `advisorNotifications.ts`.

Pasos: `left join lateral` a `quotes`; entra quien tiene `visit_date` aunque no tenga cotización ni local
elegido; campo nuevo `faltaLlanta` (sin cotización del ciclo, o sin medida); el puntaje no se rompe con
total 0; la tarjeta y el día del calendario lo dicen. Cuida que la curva de llegada (`estadisticaDeLlegada`)
no cambie de población.
**Aceptación:** test en rojo/verde con una fila con día y sin cotización; captura.

## SPRINT 4 — avisos por la app

**Empieza por aquí:** renombra esta sesión a «Sprint 4 — avisos por la app».
**Rama:** `feat/v3-avisos-por-la-app` · **Entrega:** R-14…R-19 · **Puerto:** 4440

Lee antes: `app/src/services/advisorNotifications.ts` (eventos, niveles, `notifyAdvisor`),
`avisosEnLaApp.ts` (`EVENTOS_POR_LA_APP`, `settings.avisos_solo_app`), `frenoDeAvisos.ts`,
`dailyReport*.ts`. Contexto: Meta bloqueó el número de Depot en diciembre; los avisos automáticos a
asesores por WhatsApp parecen spam. Los asesores no tienen sucursal guardada.

**Archivos permitidos:** `app/src/services/advisorNotifications.ts`, `avisosEnLaApp.ts`,
`frenoDeAvisos.ts`, nuevo `app/src/services/resumenDeLaManana.ts`, migración `049` (columna
`advisors.sucursal text null`), la sección de Avisos/asesores de `hub/src/screens/Ajustes.tsx`,
`hub/src/screens/Avisos.tsx`, `hub/src/data/avisos.ts`, nuevo `app/src/server/rutas/avisosV3.ts`
(+ línea en `admin.ts`), tests.
**Prohibido:** `followUps*.ts`, `index.ts`, `tools.ts`, `Pipeline.tsx`, `hubData.ts`, `paraCerrar*`.

Decisiones: R-14 seguro por defecto — con app activada, solo app; sin app, sigue WhatsApp hasta que el
dueño prenda el interruptor estricto. Sucursal del asesor opcional: sin sucursal recibe todo. El evento
uno-por-uno que se apaga (R-19) se sigue guardando en el historial de la app, sin sonar. El resumen de
las 8:30 reemplaza al «mensaje de la mañana» solo si no rompe lo que ya usa Competimotor: es un aviso
nuevo, por la app.
**Aceptación:** tests de reparto (quién recibe qué, por dónde), del retiro al entrar, del re-aviso a los
10 min y del resumen; las pruebas existentes de avisos en verde.

## SPRINT 5 — saludo y medidas

**Empieza por aquí:** renombra esta sesión a «Sprint 5 — saludo y medidas».
**Rama:** `feat/v3-saludo-y-medidas` · **Entrega:** R-20…R-26 · **Puerto:** 4450

Lee `docs/COMO-ARREGLAR-EL-BOT.md` y la sección de prompts de `CLAUDE.md`. El saludo es una constante en
`app/src/domain/firstContact.ts` (`firstContactReply`, `pedidoDeMedidaDelPrimerContacto`), decidida en
`app/src/index.ts:461-700`; Competimotor usa `aperturaCorta`. Las equivalentes ya existen
(`domain/equivalencia.ts`, `tools.ts:838-945`, «SIN STOCK EXACTO Y CON EQUIVALENTES» en `tools.ts:1375`).
`whatsapp-api-js` despacha `field === "calls"` (`wa/echoes.ts:11`), nadie lo escucha.

**Archivos permitidos:** `app/src/domain/firstContact.ts`, `app/src/index.ts` (**solo** el bloque del
primer contacto y una línea para enganchar llamadas), `app/src/domain/equivalencia.ts`,
`app/src/agent/tools.ts` (**solo** el texto/regla de equivalentes sin stock), `app/src/services/quoteMessages.ts`
(**solo** la variante corta), nuevo `app/src/wa/llamadas.ts`, nuevo `app/src/domain/varianteAB.ts`,
`app/src/wa/client.ts` (**solo** registrar el handler de llamadas), tests y casos del simulador.
**Prohibido:** `advisorNotifications.ts`, `followUps*.ts`, `compactPlaybook.ts` salvo una frase si la
prueba lo exige, `admin.ts`, todo `hub/`.

Decisiones: lo que tiene que cumplirse siempre va en código, no en el prompt. El saludo con medida no
manda la guía de la foto. La variante corta no quita avisos obligatorios (medida distinta a la pedida,
validez). Llamadas: una respuesta por llamada, máximo una cada 30 min por cliente, con el teléfono de la
sucursal elegida o de todas; si Meta no manda el evento, queda listo y se dice en el PR. Corre cada caso
del simulador 3 veces.
**Aceptación:** pruebas en rojo/verde por requisito; las cuatro comprobaciones del bot; transcripción del
simulador de: «hola», «hola necesito 225/70R16», «225 70», medida sin stock, cliente que vuelve.

## SPRINT 6 — reactivación automática

**Empieza por aquí:** renombra esta sesión a «Sprint 6 — reactivación automática».
**Rama:** `feat/v3-reactivacion-automatica` · **Entrega:** R-27 · **Puerto:** 4470

Lee `app/src/services/followUps.ts` (topes, bajas `opted_out_at`, `settings.pausa_por_meta`, campañas
autorizadas `:998`), `followUpProcessor.ts`, `docs/PLANTILLAS_META.md` y `hub/src/components/seguimientos.tsx`.

**Archivos permitidos:** nuevo `app/src/services/reactivacionAutomatica.ts`, `followUps.ts` y
`followUpProcessor.ts` (**solo** el enganche), migración `051`, `hub/src/components/seguimientos.tsx`
(interruptor y contador), nuevo `app/src/server/rutas/reactivacionAutomatica.ts` (+ línea en `admin.ts`),
`docs/PLANTILLAS_META.md`, tests.
**Prohibido:** `advisorNotifications.ts`, `index.ts`, `tools.ts`, `Pipeline.tsx`, `Reactivacion.tsx`, `app/src/services/reactivacion.ts`.

Decisiones: apagado al llegar (`settings.reactivacion_automatica = { activo:false, topeDiario:10 }`);
candidatos = cotizó, no compró (cruce de facturas), sin baja, sin seguimiento de reactivación previo, sin
mensaje en la ventana; grupo por último dígito: 0-3 → 14 días, 4-6 → 30, 7-9 → 60; cada envío guarda
`grupo` para medir después. **No crees la plantilla en Meta ni mandes nada real**: deja el texto
propuesto y el comando en `docs/PLANTILLAS_META.md`; sin plantilla aprobada no envía y lo dice el panel.
**Aceptación:** tests de selección, tope, bajas, pausa y grupos; corrida en seco (`dry-run`) en el simulador.

## SPRINT 7 — ventas por asesor

**Empieza por aquí:** renombra esta sesión a «Sprint 7 — ventas por asesor».
**Rama:** `feat/v3-ventas-por-asesor` · **Entrega:** R-28…R-30 · **Puerto:** 4480

`app/src/services/ventasConfirmadas.ts:151` atribuye `asesor` solo si escribió más que el bot, y
`hub/src/components/comprobables.tsx:177` llama «Bot solo» a «el asesor no escribió, o escribió una sola
vez». El nombre de quien escribió está en `messages.metadata->>'autor'`.

**Archivos permitidos:** `app/src/services/ventasConfirmadas.ts`, nuevo `app/src/services/ventasPorAsesor.ts`,
nuevo `app/src/server/rutas/ventasPorAsesor.ts` (+ línea en `admin.ts`), `hub/src/components/comprobables.tsx`,
`hub/src/screens/Dashboard.tsx`, nuevo `hub/src/data/ventasPorAsesor.ts`, tests.
**Prohibido:** `paraCerrar*` (usa `cruceVigente`: no cambies su forma, solo agrega campos), `LasDosMetricas.tsx`,
`chat.tsx`, `Pipeline.tsx`, `registroDeVentas.ts`.

Decisiones: asesor de la venta = el último que escribió desde el panel antes de la factura; lo del
celular sin nombre = «Celular del local» (no comisiona a nadie). «Qué hizo»: Necesita asesor si el
cliente pidió asesor antes de su primer mensaje; Reactivación si escribió con la ventana cerrada
(plantilla) o más de 30 días después de la cotización; si no, Seguimiento. El total y el rango de arriba
no cambian: solo cambia el reparto. No rompas el cruce que usan `paraCerrar` y el festejo de ventas.
**Aceptación:** tests del reparto (una sola vez → asesor), del CSV y de «sin celular no cuenta»; captura.

## SPRINT FINAL — revisión y publicación

Lo hace la sesión que coordina: revisa cada PR contra sus R-xx, corrige lo bloqueante en la rama, mergea
por riesgo (S3, S7, S1, S2, S6, S4, S5), resuelve `BITACORA.md` y la línea de `admin.ts`, reconstruye el
panel (`cd hub && npm run build`) y lo commitea, corre typecheck y las cuatro del bot, publica `main` y
comprueba que los tres servicios sirven el `index-<hash>.js` nuevo. Informe R-01…R-31 con ✅/⚠️/❌.

### Archivos calientes y quién los toca

| Archivo | Sprints |
|---|---|
| `app/src/server/admin.ts` | todos: una línea cada uno, en el mismo punto (conflicto trivial) |
| `BITACORA.md` | todos: una entrada arriba |
| `hub/src/data/types.ts` | S2 (tres campos opcionales en `Ticket`) |
| `hub/src/App.tsx` | S2 |
| `app/src/index.ts`, `tools.ts` | S5 |
| `followUps*.ts` | S6 |
| `ventasConfirmadas.ts` | S7 |

Todos los sprints corren a la vez.
