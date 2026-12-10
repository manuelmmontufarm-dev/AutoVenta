# Promociones que el negocio arma solo

Desde el 24-nov-2026 el negocio maneja sus promociones en el panel, pestaña **Promociones**
(escritorio; la ve quien tiene el permiso «Ajustes»). Ya no hace falta un deploy para crear,
cambiar, prender o apagar una promoción.

## Cómo la usa el negocio

1. **Nueva promoción** → elige el tipo. Desde ese toque la promoción ya se dibuja a la derecha: los
   tipos con números nacen con los de su insignia (4x3, la 2.ª con 50 %, 10 % desde 4 llantas).
2. Los números de la promoción y, debajo, **«Qué va a pasar»**: la regla en una frase y la cuenta
   con 1, 2, 3 y 4 llantas en una llanta de ejemplo (cuánto paga y cuánto ahorra).
3. Nombre, texto extra y fechas: todo opcional. Sin nombre, se llama como lo que es («4x3»).
4. **Baja el Excel** (todas sus llantas con stock y precio de hoy, con IVA), llena solo las columnas
   amarillas y lo **sube**: ve cómo queda cada llanta, cuáles no entran y por qué. Nada cambia
   hasta que guarda.
5. **Guardar y prender** (o guardar apagada). Después: interruptor, «Nombre y fechas»,
   «Cambiar llantas o precios» (baja el Excel con lo guardado) y «Quitar» (se archiva).

## Tipos

| Tipo | Qué llena | Cuenta |
|---|---|---|
| Precio de promoción | Precio nuevo por llanta | el de hoy queda tachado |
| Porcentaje de descuento | % por llanta | precio de hoy × (1 − %) |
| Dólares de descuento | $ menos por llanta | precio de hoy − $ |
| Precio por llanta 1, 2, 3 y 4 | precio de cada posición (vacío = normal, 0 = gratis) | suma de las posiciones; con 5+ se repite |
| Lleva N, paga M | X en las que aplican | 4x3, 3x2, 2x1… |
| La N.ª llanta con descuento | X en las que aplican | cada 2.ª/3.ª/4.ª con % menos (100 = gratis) |
| Precio por par o por juego | precio del par y/o del juego de 4 | paquetes primero, el resto a precio normal |
| Descuento por cantidad | X en las que aplican | escalones: desde N llantas, % en todas |
| Regalo o beneficio | X en las que aplican | no cambia el precio; sale como beneficio |

## Cómo llega al cliente (y por qué los PDF cuadran)

Toda promoción termina en **un precio por llanta**, montado sobre el mecanismo del precio tachado
que ya usaba el Black Friday de Competimotor (`domain/preciosEspeciales.ts`): `minimumPriceWithTax`
es el de la promo y `customerPriceWithTax` el de siempre. La pieza, el PDF, el texto, las cuotas,
el Guardián y la cotización firmada leen esa misma cifra; nadie la recalcula.

- **Parejas** (precio, %, $): se aplican al catálogo en cada sincronización.
- **Por cantidad** (por llanta, NxM, N.ª, juego, escalonada): el catálogo queda a precio normal y la
  llanta lleva `promocionPorCantidad`; al cotizar, `productoParaCantidad(llanta, cantidad)` devuelve la
  llanta con el precio por llanta = total de la promo ÷ cantidad (hacia abajo al centavo: el cliente
  nunca paga más que la cuenta). Con una cantidad que no rebaja (2 llantas en un 4x3) sale a precio normal.
- **Regalo**: va con los beneficios de la pieza y como línea 🎁 en el texto.

Candados: la llanta tiene que estar en el inventario de hoy, con la misma medida que tenía al subir
el Excel; el precio de la promo tiene que ser **menor** que el de hoy; fuera de fechas o apagada, no
existe. Un descuento de más de 50 % se avisa («revise que no sea un tipeo») pero no se bloquea.

## Las promociones no se suman (10-dic-2026)

Regla de Manuel: **cada promoción se cuenta sola sobre el precio sin descuento y la llanta se lleva
la que la deja más barata.** Si hay 25 % en Kenda y Winrun y 30 % en Winrun, las dos prendidas: la
Winrun va con 30 % (no 25 + 30) y la Kenda con 25 %. Quien quiera una rebaja mayor crea una
promoción con ese número.

- Con el «Descuento de siempre» prendido, las demás promociones se cuentan sobre la **lista**, no
  sobre el precio ya rebajado. Una que no le gana al precio de hoy no entra (el panel lo dice).
- Las promociones por cantidad se guardan todas en la llanta y `productoParaCantidad` elige la más
  barata **para la cantidad que lleva**. En el empate gana la promoción (4 llantas con 25 % y con 4x3
  cuestan lo mismo, y se dice 4x3).

## El 4x3 es una promoción, no un botón (10-dic-2026)

El botón de Ajustes «Cómo se dice el descuento» (porcentaje / 4 llantas por el precio de 3) se quitó:
decía «4x3» a toda llanta con 24–26 % de descuento. Ahora una llanta se dice 4x3 **solo si tiene una
promoción «Lleva 4, paga 3» vigente**, y esa lleva la explicación llanta por llanta («Llanta 1, 2 y 3
a $X · Llanta 4 GRATIS · total 3 × $X»), con el total firmado exacto.

- «Lleva N, paga M» puede ir en **todas las llantas sin Excel** (botón «Guardar para todas y
  prender» en el paso 4) o solo en las del Excel.
- Depot tenía el botón en 4x3: al arrancar se le sembró una promoción «4x3» para todas, prendida
  (`origen = ajustes:4x3`, una sola vez). Con el «Descuento de siempre» también prendido: 4 u 8
  llantas van en 4x3 y 1, 2, 3 o 5 con el −25 %. Apagando el de siempre, menos de 4 va a lista.
- Cuáles llantas tienen 4x3 lo deja el catálogo en `domain/promocion.ts` (`fijarCodigosEn4x3`);
  la pieza, el PDF, el texto y el Guardián preguntan `modoDelCodigo(codigo)`.

## El «Descuento de siempre» de Depot (24-nov-2026)

Depot da −25 % en todas sus llantas, siempre. Antes venía escondido en el «precio mínimo» del
Interbot; ahora es una promoción más en la pestaña, sembrada una vez desde la política
(`politica.descuentoDeSiempre`, origen `politica:descuento-de-siempre`):

- Es un **porcentaje para todas las llantas** (`parametros: { todas: true, porcentaje: 25 }`), sin Excel.
  En el panel tiene interruptor, «Nombre y fechas» y «Quitar»; no tiene «Ver llantas» ni Excel.
- **No es un rótulo de promoción**: baja el *precio de hoy* de cada llanta (lista − 25 %) y la
  cotización se ve como siempre (lista tachada, «−25 %»). Lo aplica `services/precioDeVenta.ts`
  al poner precios, no `aplicarPromociones`.
- **Las demás NO se suman encima** (desde el 10-dic-2026; antes sí): se cuentan sobre la lista y
  gana la más barata (10 % del panel pierde contra el −25 %; 30 % del panel → 252,66 × 0,7 = 176,86).
  El Black Friday de temporada (2.ª llanta) se cuenta sobre la lista y reemplaza al −25 % solo si
  deja las llantas más baratas; si una promo del panel sale todavía más barata, gana la del panel.
- **Apagada** (o vencida o quitada): se cotiza a la lista de Contífico, sin tachado. Sin sembrar,
  o si la base no contesta, manda el 25 % de la política.

La lista de Depot sale de Contífico, de la empresa que factura (`CONTIFICO_FACTURAS_API_KEY`,
leída entera cada hora); el Interbot queda de respaldo para lo que falte o no tenga sentido contra
el costo (fuera de 1,2–3,5 veces). Ver el encabezado de `services/precioDeVenta.ts`.

## El Black Friday de Depot en la pestaña (24-nov-2026)

La 2.ª llanta al 60 % (Falken y Kenda, sobre la lista) vivía solo en el código
(`politica.promocionDeTemporada`) y se prendía en Ajustes → «Modo promoción». Ahora también es una
fila de la pestaña, sembrada una vez (origen `politica:temporada`, tipo `enesima` con
`{ temporada: true, posicion: 2, porcentaje: 60, marcas: [...] }`, sin Excel):

- **Interruptor**: apagada o quitada, no hay Black Friday en ningún lado (cotización, pieza, PDF,
  saludo, guardián). Prendida, corre en sus fechas.
- **Nombre y fechas**: la fecha de fin del panel es la que dice el bot («válido hasta el 7 de
  diciembre»). El texto extra es el lema del saludo; vacío, va el de la política.
- Las cuentas siguen en `domain/promocionDeTemporada.ts`; el panel solo pone encima interruptor,
  fechas, % y lema (`fijarTemporadaDelPanel`, en cada sincronización del catálogo).
  `aplicarPromociones` no la toca. Sin sembrar o sin base, rige la política tal cual.
- «Quién ve Black Friday» (apagada / solo números de prueba / todos; antes «Modo promoción» en
  Ajustes) está plegado debajo de las promociones: las dos llaves tienen que estar abiertas. Se abre
  solo y avisa cuando no está en «todos».
- Prenderla a mitad de una conversación no rehace la cotización que el cliente ya tiene: la
  siguiente cotización nueva sí sale con la promo.

## Dónde vive

- `app/src/domain/promociones.ts` — tipos, cuentas y candados (puro).
- `app/src/services/promociones.ts` — tabla `promociones`, Excel de ida y vuelta, vista previa.
- `app/src/services/catalog.ts` — las aplica en cada sincronización y programa el cambio de vigencia.
- `app/src/server/admin.ts` — rutas `/api/promociones*`.
- `app/src/services/vistaPreviaDeOferta.ts` — qué llanta dibuja la vista previa y con qué oferta.
- `hub/src/screens/Promociones.tsx` — la pantalla.
- Pruebas: `app/test/promociones.test.ts`, `app/test/vistaPreviaDeOferta.test.ts`.

La lista que venía en el código (`politica.preciosEspeciales`, Black Friday de Competimotor) se
siembra **una vez** en la tabla al arrancar (`origen = politica:<nombre>`); desde ahí la maneja el
negocio. Si la base no contesta y nunca se cargó, el catálogo cae a la lista del código.

## Lo que no hace (todavía)

- La lámina de comparación no conoce la cantidad: muestra el precio normal en promos por cantidad.
- La pestaña no está en el teléfono.

## La pantalla: precio, lo que incluye y diseño (24-nov-2026)

Promociones absorbió Ajustes → Piezas. Tres pasos y, a la derecha, la cotización como le llega al
cliente (`hub/src/components/piezas.tsx`):

- **Promociones**: lo de arriba. Se guarda al tocar.
- **Lo que incluye**: los beneficios («INCLUYE»), cada uno con su interruptor y, si hace falta,
  condiciones (solo una marca, desde N llantas, hasta una fecha). Se guarda al tocar.
- **Diseño**: el tema (cinta de temporada), cómo se dice el descuento (25 % o 3x4) y, plegado,
  plantilla, colores y letra. Esto se prueba en la vista previa y sale a los clientes con
  **Aplicar**; «Deshacer» vuelve a lo que está saliendo.

La vista previa se pide al ancho del recuadro (`/api/pieces/preview.png?ancho=860`): mismo dibujo,
menos píxeles, ~0,3 s. La pieza que recibe el cliente sale a su tamaño de siempre.

## Al instante, y cada promoción «en acción» (4-dic-2026)

Manuel: «se demora demasiado en activar y apagar», «está prendida la 2.ª −60 % y sigue saliendo el
porcentaje», «elegí 4x3 y el PDF no dice nada de 4x3».

- **El interruptor no espera al inventario.** Cambiar una promoción rearma el catálogo con el
  inventario que ya está en memoria (`reaplicarPromocionesAlCatalogo`, `services/catalog.ts`): de
  varios segundos (bajar Contífico entero) a milisegundos. Los armados van en fila: dos cambios
  seguidos publican siempre el último. En la pantalla el interruptor cambia en el mismo toque y al
  servidor va un cambio a la vez; si falla, vuelve atrás y lo dice.
- **La imagen de una promoción la muestra siempre funcionando**, aunque esté apagada, vencida,
  programada o con «Quién la ve» en Nadie; la nota de arriba dice por qué hoy ningún cliente la
  recibe (`info.enAccion`, y `estado` con el motivo). Solo es la imagen del panel: una promoción
  que no corre sigue sin cotizarse. «Ver lo de hoy» muestra lo que recibe el cliente de verdad.
- **La cuenta de 1 a 4 llantas** (`info.cuentas`) va sobre la imagen y en «Qué va a pasar»; tocar
  una cantidad la dibuja.
- **La pieza nombra la promoción también con el tema «Normal»** (`muestraFranjaDePromocion`):
  «Normal» apaga la franja de la promo de temporada, no el nombre de una promoción del panel. Esto
  SÍ cambia lo que recibe el cliente: una llanta con promoción del panel sale con la franja
  «4X3 · PRECIO ESPECIAL −N %». Con un tema de cinta propia (Navidad…) sigue yendo solo la cinta.
- La lista dibuja cada promoción por adelantado, así «Ver cómo le llega al cliente» sale de memoria.

## La vista previa sigue a lo que se toca (3-dic-2026)

Manuel: «no puedo VER lo que estoy armando». Antes la imagen de la derecha dibujaba siempre una
llanta aro 16 de la muestra; por eso el Black Friday de Competimotor (aros 18–20) estaba prendido y
no se veía, prender/apagar no cambiaba nada y «Nueva promoción» escondía la vista previa.

Ahora el panel le dice al servidor **qué se está mirando** (el «foco», parámetro `foco` de
`/api/pieces/preview.png`) y el servidor elige la llanta (`app/src/services/vistaPreviaDeOferta.ts`):

- **Sin foco**: la muestra de siempre, salvo que no lleve ninguna promoción y otra llanta sí: esa va
  primero (así una promoción prendida siempre se ve).
- **Una promoción guardada** (`{clase:"promocion", id}`): una de SUS llantas. Prendida, con la
  promo; apagada, vencida o programada, la misma llanta sin ella, y la nota dice por qué.
- **Una promoción sin guardar** (`{clase:"borrador", borrador, subida?, reemplaza?}`): se monta
  con `aplicarPromociones` —el mismo código del catálogo— sobre copias de las llantas, nunca sobre
  el catálogo real. Sin Excel se dibuja con un valor de ejemplo (el negocio puede cambiarlo; no se
  guarda); con el Excel ya subido, con SUS llantas y SUS valores. `reemplaza` es para «Cambiar
  llantas o precios» de una guardada: el borrador ocupa su lugar en vez de competir con ella.
- **«Cómo se dice el descuento»** (`{clase:"descuento"}`): una llanta con 24–26 % de descuento,
  con 4 llantas, que es donde «−25 %» y «4x3» se distinguen. Si no hay ninguna, lo dice.

Además `cantidad` (1–12) y `codigo` (la fila que se tocó en una tabla). La respuesta trae la
cabecera `X-Vista-Previa` (JSON en `encodeURIComponent`): qué llanta se dibujó, con cuántas, y en
palabras qué pasó («está apagada», «con 3 llantas no rebaja», «falta decir cuántas paga»). Es el
pie de la imagen en el panel. Los beneficios van con sus condiciones (`beneficiosJson`) y el
servidor deja solo los que le tocan a esa marca y cantidad, como en la cotización real.

Cada promoción y cada tipo lleva su **insignia** con sus números (`insigniaDePromocion`):
«−25 %», «−$20», «desde $75», «4x3», «2.ª −60 %», «4 por $399», «Regalo».

La **comparativa** salió de esta pantalla (no se diseña acá: sale siempre con la plantilla
clásica). El bot la sigue mandando con `enviar_comparacion`; nada de eso cambió.
