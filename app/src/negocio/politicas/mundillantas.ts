/**
 * LA POLÍTICA COMERCIAL DE MUNDILLANTAS / COMPETIMOTOR (Santo Domingo).
 *
 * Solo lo confirmado en el pitch del 4-nov-2026
 * (`docs/reuniones/2026-11-04-mundillantas-competimotor.md`), en las
 * respuestas de Jenny por WhatsApp del 6-nov y en `docs/MULTICLIENTE.md` §3.3. Lo que falta queda vacío o en null, NUNCA con
 * los valores de Depot: un bot sin formas de pago confirmadas no promete
 * ninguna, que es lo correcto durante la prueba de 2 semanas. La lista de lo
 * que falta la produce `faltantesDeLaPolitica` y vive en
 * `docs/clientes/mundillantas-arranque.md` (preguntas 6, 7 y 8).
 */
import type { PoliticaComercial } from "../politica.js";
import { LLANTAS_BLACK_FRIDAY } from "../politicas/mundillantasBlackFriday.js";

/** Primera fila del «cuadro rojo» de la lista de Black Friday («PROMOCIÓN TODO EL MES»). */
const FILA_DEL_CUADRO_ROJO = 116;

/** El envío a otras ciudades, en una frase: es la única que hay que cambiar para un envío gratis. */
const ENVIO_A_OTRAS_CIUDADES =
  "Envíos a otras ciudades: sí, por Laar Courier o Transportes Bemaut, y el envío lo paga el cliente. Cuánto cuesta lo confirma un asesor.";

export const POLITICA_MUNDILLANTAS: PoliticaComercial = {
  // Jenny, 6-nov: «efectivo, transferencia, tarjetas de crédito todas hasta 6
  // meses sin intereses. Y 1 año con intereses». No nombró descuento por
  // efectivo: null hasta que lo confirme (el bot no lo ofrece).
  formasDePago: ["efectivo", "transferencia", "tarjeta de crédito"],
  cuotasSinIntereses: "hasta 6 meses sin intereses con todas las tarjetas de crédito (hasta 12 meses con intereses)",
  // Precio B (tarjeta) es el precio de la cotización y C (efectivo) se ofrece
  // aparte: no hay descuento sobre la cotización (salvo Black Friday, que la
  // pieza ya muestra tachado).
  cotizacionConDescuento: false,
  // Carlos Romero, 20-nov-2026 (WhatsApp): «Corregir PRECIO en cotizaciones:
  // dar precio 2 y cotizar en P2 y P3». Jenny, 18-nov: A = normal, B = con
  // tarjeta de crédito, C = efectivo y transferencia, D = nunca. Se cotiza
  // con B (las 6 cuotas también) y el C se ofrece si paga en efectivo o por
  // transferencia, o si pide descuento. El A no se usa en ningún lado.
  precioDeCotizacion: "tarjeta",
  // Carlos, 2-dic-2026: la «lista de precio mayorista» de llantas que consiguen el mismo día.
  listaDePedido: true,
  // Excel AROS2027 (22-dic-2026): juegos de 4 aros, del 13 al 20.
  vendeAros: true,
  // Manuel, 20-nov-2026 (capacitación con Carlos): la lista de 2 o 3 opciones
  // cierra con botones 1 / 2 / 3 para tocar, en vez de escribir el número.
  botonesDeOpciones: true,
  // Black Friday (lista de Carlos, 20-nov). Rigió entera (las dos secciones)
  // hasta el 24-nov. Carlos, 24-nov-2026 8:14: «de esta lista hay un cuadro
  // rojo. Ese cuadro va a estar con promoción hasta el 05 de diciembre, las
  // otras llantas vuelven a precio normal». El cuadro rojo es la sección
  // «LLANTAS PROMOCIÓN TODO EL MES» (filas 116 en adelante, aros 18 a 20): 27
  // de las 116 que cruzaron. Las otras 89 («jueves, viernes, sábado y lunes»)
  // vuelven a P2. El precio de la lista es el final por llanta, con IVA y
  // servicios (docs/clientes/competimotor-black-friday-2026.md).
  preciosEspeciales: {
    nombre: "Black Friday",
    desde: "2026-11-20T00:00:00-05:00",
    hasta: "2026-12-05T23:59:59-05:00",
    vigenciaLarga: "hasta el sábado 5 de diciembre",
    vigenciaCorta: "hasta el sábado 5-dic",
    llantas: LLANTAS_BLACK_FRIDAY.filter((l) => l.fila >= FILA_DEL_CUADRO_ROJO),
  },
  // Manuel, 20-nov: «no gracias» a secas es «esa no»: se le ofrece otra (CM28).
  noGraciasPideOtraOpcion: true,
  // Carlos y Jenny, 21-nov-2026: «no existe la palabra no hay al cliente:
  // siempre hay o podemos conseguirle»; sin stock, opciones parecidas + aviso
  // al vendedor para que vea una solución.
  nuncaDecirNoHay: true,
  // Auditoría 26-nov-2026, familia F-06 (sprint 5): ver `PoliticaComercial.casosSueltosF06`.
  casosSueltosF06: true,
  // La misma regla de `ENVIO_A_OTRAS_CIUDADES` (Jenny, 18-nov), dicha al cliente.
  // Solo lo confirmado: courier y que el envío lo paga el cliente. Costo y forma
  // de pago a distancia NO están confirmados: los dice el asesor (coordinadora, ronda 2).
  envioAlClienteDeOtraCiudad:
    "Le podemos enviar las llantas a su ciudad por *Laar Courier* o *Transportes Bemaut*; el envío lo paga el cliente. El costo del envío y la forma de pago se los confirma un asesor.",
  descuentoEnEfectivo: null,
  // No ofrecieron beneficio por redes; si lo piden, va acá palabra por palabra.
  beneficioDeRedes: null,
  // Jenny, 18-nov: envían a otras ciudades por Laar Courier o Transportes
  // Bemaut, y (18-nov, noche) el envío lo paga el cliente. Cuánto cuesta: el asesor.
  vendeADistancia: true,
  // Respuestas de Jenny del 18-nov (`docs/clientes/Preguntas-…-respondido-18nov.xlsx`),
  // sin agregarles plazos, precios ni condiciones que ella no escribió.
  hechosConfirmados: [
    // ENVÍO GRATIS: Jenny dijo el 18-nov (noche) que por Black Friday «podemos
    // hacer envío gratis», pero NO lo confirmó. Para prenderlo cuando lo
    // confirme, cambiar SOLO esta frase (p. ej. «…: el envío es gratis hasta el
    // 30-nov») y desplegar; nada más lo dice.
    ENVIO_A_OTRAS_CIUDADES,
    // Excel AROS2027, 22-dic-2026. Los aros los atiende su propio carril; esto es para el turno de llantas.
    "También venden AROS (rines de aluminio) por juego de 4, del 13 al 20. El precio de las llantas es solo de las llantas: no incluye los aros. Si pregunta por aros, dile que sí hay y pregúntale para qué vehículo y de qué número.",
    "Reciben aros y llantas usadas como parte de pago. Cuánto se le reconoce lo evalúa un asesor.",
    // Jenny, 18-nov (noche): «hora y media, porque se hace un chequeo general del carro».
    "Instalación: se atiende por orden de llegada y también con cita, y demora hora y media porque se hace un chequeo general del carro.",
    // Carlos, 20-nov-2026: «Las únicas marcas que manejamos con seguro son
    // KENDA y FALKEN». Corrige a Jenny (18-nov), que había sumado Winrun y Maxxis.
    "El seguro contra impacto se hace válido solo con la factura de la compra y solo en Kenda y Falken. Winrun, Maxxis y las demás marcas NO llevan seguro contra impacto: solo garantía de fábrica.",
    // Jenny, 18-nov (noche): incluye «rotación de llantas, revisión mecánica y nitrógeno gratis».
    "El mantenimiento cada 10.000 km va incluido comprando 2 o 4 llantas: rotación de llantas, revisión mecánica y nitrógeno, sin costo.",
    // Manuel, 13-dic-2026. Condicionada a propósito: el sorteo vive en los
    // beneficios del panel y se apaga allí; esta frase no lo promete sola.
    "Sorteo navideño: solo si entre los beneficios vigentes figura un boleto o cupón para el sorteo. En ese caso, para recibirlo el cliente le dice al vendedor en el local que viene de ventas digitales. El premio NO son llantas: son premios navideños y cuáles son se confirma en el local; no inventar el premio. Si no figura entre los beneficios, no hay sorteo.",
  ],
  // Lo que dicen los letreros de sus locales (fotos de Jenny, 6-nov). El bot
  // los nombra pero no los cotiza: van al asesor (`productosQueDerivaAlAsesor`).
  serviciosQueOfrece: ["alineación y balanceo", "frenos", "mecánica", "lubricantes", "baterías"],
  // [SUPUESTO] gentilicio de Santo Domingo de los Tsáchilas; nadie lo confirmó,
  // pero un gentilicio equivocado no promete nada — solo da tono al prompt.
  gentilicio: "santodomingueño",
  variedadDeEspanol: "Español natural de Ecuador",
  // Jenny, 8-nov: «se vende cualquier número de llantas» (1, 2 o 3). El bot
  // ya cotiza la cantidad que pide el cliente; el 4 es solo lo que asume
  // cuando no la dice, y es además el mínimo de la alineación incluida.
  juegoCompleto: 4,
  // ~10 marcas que la escalera no conoce: el escalón premium/equilibrio/
  // económica sale del precio dentro del conjunto (decidido en §3.3 punto 2).
  escalonPorPrecio: true,
  // Reunión 18-nov-2026 (min. 00:00–01:46): primero Falken, Winrun y Kenda (sus
  // marcas de mayor margen y con garantía) + 1 de mayor inventario entre las
  // demás; «qué más tiene» trae el resto hasta ~10. La 4.ª cambia sola con el
  // Excel diario de Fénix. Ver `domain/recomendacionPorMarca.ts`.
  recomendacionPorMarca: {
    marcasPrimero: ["FALKEN", "WINRUN", "KENDA"],
    extrasPorInventario: 1,
    topeConMasOpciones: 10,
    // Auditoría 9-dic-2026 (Manuel): máximo 3 por lámina — la más barata, la
    // recomendada y la premium. Con 4 cotizaba el 8 %. «Qué más tiene» trae el resto, de a 3.
    porLamina: 3,
  },
  // Lo que venden pero el bot NO cotiza: avisa al asesor del local (§3.3 punto 4).
  productosQueDerivaAlAsesor: ["lubricantes", "baterías", "aceites", "taller"],
  asesorEnReglas: "el asesor",
  // Sprint 2 (auditoría 26-nov-2026, F-02/F-03): 128 chats vieron la lista y
  // solo 36 pidieron cotización. Los asesores cierran con el precio en efectivo
  // (C), el bloque de lo incluido y «¿le agendo una cita o puede acercarse
  // hoy?» (chat 469); el bot mostraba solo el de tarjeta (B).
  ventaConDosPrecios: true,
  // Carlos y los asesores: «Promoción por la compra de 2 o 4 llantas… Incluye
  // sin costo». Las líneas son las de la tabla `benefits` del panel.
  encabezadoDelIncluye: "sin costo, comprando 2 o 4 llantas",
  // Sprint 1 — F-01 (auditoría 26-nov-2026): un solo stock entre locales y los
  // asesores consiguen las que faltan («Sí tenemos», 1331/1344/469). Con stock
  // ≥ 1 se muestra y se cotiza lo pedido; al cliente no se le nombra el stock.
  stockCortoSeVende: true,
  // «Pantanera» = M/T, y R/T también sirve (Carlos y Jenny): el M/T que pone el
  // modelo no deja fuera a la R/T cuando el cliente solo dijo el uso (469).
  usoDelClienteAmpliaElTipo: true,
  // Sprint 4 — familia F-05, auditoría 26-nov-2026. «Lo incluido» es lo que
  // confirmaron Jenny y Carlos (incluido comprando 2 o 4; alineación solo con
  // 4), dicho para el juego de 4 que es el que se cotiza por defecto.
  seguimientos: {
    respetarPlazoDelCliente: true,
    diasHastaRetomar: 3,
    incluidoEnLaCompra:
      "Comprando las 4 le incluye sin costo enllantaje, balanceo, nitrógeno y alineación, y el mantenimiento cada 10.000 km (rotación, revisión mecánica y nitrógeno)",
    retomadaSinSeparador: true,
    preguntaConDiaNoAgenda: true,
    recordatorioSoloConCotizacion: true,
    // Manuel, 22-dic-2026: uno por silencio y máximo dos por cliente.
    maximoPorSilencio: 1,
    maximoPorCliente: 2,
  },
  // Sprint 3 — auditoría 26-nov-2026 (F-04): la apertura larga (guía + «sin ese
  // dato no le puedo asegurar…») dio medida en 58 % de los chats; la corta, 73 %.
  aperturaCorta: true,
  // Manuel, 13-dic-2026: detrás de la presentación, el sorteo navideño y el
  // pedido de avisar que viene de ventas digitales. Sale solo mientras el
  // beneficio del sorteo esté vigente en el panel (Carlos lo cargó el 7-dic,
  // hasta el 19-dic, en las dos marcas). Las condiciones del boleto las dice el
  // beneficio del panel en la cotización: acá no se repiten, porque no son las
  // mismas en Competimotor (cupón por $100) y Mundillantas (boleto con 2 llantas).
  anuncioDelSaludo: {
    beneficioQueLoPrende: "sorteo",
    // Manuel, 15-dic-2026: el premio NO son llantas (son premios navideños que
    // se confirman en el local). Lo que cambia por marca es cómo se gana el boleto.
    textoPorIdentidad: {
      mundillantas: [
        "🎄 *¡Felicitaciones!* Por escribirnos por WhatsApp en diciembre tiene una promoción especial: por la compra de *2 llantas* recibe *1 boleto* para nuestro *sorteo navideño*. 🎁",
        "",
        "Para recibir su boleto, solo dígale al vendedor en el local que viene de *ventas digitales*.",
      ].join("\n"),
      competimotor: [
        "🎄 *¡Felicitaciones!* Por escribirnos por WhatsApp en diciembre tiene una promoción especial: por cada *$100 en compras* recibe *1 cupón* para nuestro *sorteo navideño*. 🎁",
        "",
        "Para recibir su cupón, solo dígale al vendedor en el local que viene de *ventas digitales*.",
      ].join("\n"),
    },
  },
};
