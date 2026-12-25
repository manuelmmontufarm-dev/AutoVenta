# Neumo: el organismo que mejora el bot solo

Vive dentro del servidor de Depot. Una vez por hora despierta («latido»), mide sus pruebas, lee chats, anota lo que
aprendió y arma la siguiente prueba. No le pide permiso a nadie para probar **cómo se dicen** las cosas. No puede tocar
precios, promociones, condiciones ni plantillas, y nunca manda más mensajes que antes.

Se ve y se le habla en el panel → **Neumo** (`#/neumo`). Solo entra Manuel (su usuario del panel, así que vale lo que valga su clave): la página muestra fallas del bot y pruebas
a medias, así que al equipo de la tienda ni le aparece.

## Un latido, paso a paso

| Paso | Qué hace | IA |
|---|---|---|
| 1. Medir | Cuenta cada prueba, frena la que hace daño, cierra la que llegó a su tamaño, adopta la ganadora | No |
| 2. Leer | Hasta 40 chats callados hace más de 3 h: nota, error grave, oportunidad | Haiku 5.5 |
| 3. Repasar (de noche) | Junta los errores que se repiten y le escribe a Manuel | Opus 5.6 |
| 4. Probar | Si hay un punto libre, inventa una idea; otro Opus, sin ver el razonamiento, la aprueba o la rechaza | Opus 5.6 |

Cada paso se cae solo: si uno falla, los demás siguen. **Nada de esto corre dentro de un turno**, así que un problema de
Neumo no puede dejar a un cliente sin respuesta: el bot sigue con el último plan que leyó, o con lo de siempre.

## Los seis puntos que puede cambiar

| Punto | Dónde sale | Qué lo decide |
|---|---|---|
| `pedido_medida` | Primer saludo | % que llega a la cotización en 48 h |
| `invitacion` | Después de cotizar | % que da el día de visita en 72 h |
| `motivo_dia` | Al pedir el día, con local elegido | Igual |
| `hora_seguimiento` | Primer recordatorio tras cotizar | Igual |
| `texto_seguimiento` | Ese mismo recordatorio | Igual |
| `indicacion` | Una costumbre para el vendedor | % de chats leídos sin error grave |

Los fijos viven en [`app/src/domain/neumo.ts`](../../app/src/domain/neumo.ts) (`PALANCAS`), con lo que un texto nunca
puede decir (`PROHIBIDO`). Para agregar un punto: se suma a `PALANCAS`, se usa `textoDeNeumo(...)` donde sale el texto y
se llama a `anotarExposicion(...)` **en los dos grupos y en todos los caminos que lleguen ahí**. La pregunta del día
salía por dos caminos y al principio solo uno contaba; se vio en el simulador, no leyendo.

**Por qué se mide la visita y no la venta.** Las ventas con factura son pocas y llegan semanas después: una prueba por
ventas tardaría meses. Dar el día es, de lo que el bot puede mover, lo que mejor separa a los que compran. Es una
correlación, no una prueba de causa; por eso Neumo también muestra las ventas aparte.

## Cómo decide

- **Mitad y mitad por teléfono**, y cada prueba reparte distinto, así varias corren a la vez sin mezclarse.
- **Uno de cada diez clientes es testigo**: nunca recibe nada de Neumo. Es la única forma de saber si todo junto ayudó.
- **Tamaño antes de empezar**, según cuántos chats entran. Mira dos veces: a la mitad (exige mucho, z 2,797) y al final
  (z 1,977). Mirar todos los días y parar cuando «ya se ve bien» inventa ganadores.
- **Freno** a z ≤ −3, y también si suben las quejas o bajan las visitas.
- **Solo cuenta a quien le cambió algo.** Si de noche los dos recordatorios caen a la misma hora, ese chat no entra. Quien ya había
  dado su día tampoco entra a una prueba que busca que lo dé.
- **La prueba de la espera compara dos rutinas**: temprano y otra vez después, contra una sola vez casi un día más tarde (el segundo
  recordatorio ya no cabe en las 24 h). Si gana, no se sabrá si fue por esperar o por insistir menos.
- **Empate = se queda lo de siempre**, y queda anotado para no repetir la idea.
- Si WhatsApp estuvo caído, esas horas se devuelven a la prueba.

## Plata

Tope de **0,75 USD al día** para trabajar y 0,25 para conversar (`TOPE_USD`). Al llegar, espera a mañana. Va en
`neumo_gasto` (también lo que falló después de pensar, a su precio máximo), aparte de `ai_runs`: **no se le factura a Depot**, pero sale del mismo saldo de Anthropic que el bot.

## Apagarlo

- **Todo:** el botón «Ponerlo a dormir». Dejan de correr las pruebas; lo ya ganado se queda.
- **Una prueba:** «Parar» en su tarjeta. **Una mejora ya adoptada:** «Volver a lo de antes».
- **Desde el código:** `neumo: false` en [`politicas/depot.ts`](../../app/src/negocio/politicas/depot.ts). Otro cliente
  no lo tiene mientras su política no lo prenda.

En staging, en el simulador y en las pruebas no late. Para forzarlo: `NEUMO_LATIDO=1`.

## Lo que NO hace

**No arregla el programa.** Si el error es de código (un recordatorio con la fecha equivocada), lo deja en «Errores que
se repiten» con un botón que copia el encargo para Claude. Un arreglo así pasa por prueba, PR y revisión.

## Dónde está cada cosa

- Reglas y cuentas: `app/src/domain/neumo.ts`, `domain/laboratorio.ts`. Reparto: `domain/neumoPlan.ts`, `services/neumoPlan.ts`.
- El cerebro: `app/src/services/neumo.ts`. Rutas: `server/rutas/neumo.ts`. Página: `hub/src/screens/Neumo.tsx`.
- Tablas `neumo_*` (migración 053) y `settings`: `neumo`, `neumo_vigentes`.
- Pruebas: `app/test/neumo.test.ts`, `app/test/neumo.integration.test.ts`.

**El repo es público:** ni cifras del negocio ni textos de clientes van a esta guía. Los números se ven en la página.
