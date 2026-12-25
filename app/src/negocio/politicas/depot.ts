/**
 * LA POLÍTICA COMERCIAL DE DEPOT TIRE — el contrato vivo.
 *
 * Cada texto de acá salió TAL CUAL de donde estaba clavado antes
 * (`domain/datosDelNegocio.ts:51-61`, `domain/beneficioDeRedes.ts:36-41`,
 * `agent/prompts.ts`, `agent/compactPlaybook.ts`, `agent/tools.ts:3517-3520`).
 * Si uno cambia, cambia lo que el bot le dice a los clientes de Depot en
 * producción: las pruebas de `test/politica.test.ts` y
 * `test/prepararSalidaPagos.test.ts` lo fijan byte a byte.
 */
import type { PoliticaComercial } from "../politica.js";

/** El −25 % que Depot da a todos (Manuel, 24-nov y 8-dic-2026). */
const DESCUENTO_DE_SIEMPRE = 25;

export const POLITICA_DEPOT: PoliticaComercial = {
  formasDePago: ["efectivo", "tarjeta", "transferencia"],
  // Manuel, 12-sep-2026 21:37: «que cuando pregunte si es más caro con tarjeta
  // diga que NO». Lo del efectivo cambió el 8-dic-2026 (ver abajo).
  cuotasSinIntereses: "3 y 6 meses sin intereses",
  cotizacionConDescuento: true,
  neumo: true,
  // «No gracias» se despide con el texto aprobado de siempre; ofrecer otra
  // opción como en Competimotor es decisión de Manuel. Ver politica.ts.
  noGraciasPideOtraOpcion: false,
  // Hasta el 8-dic-2026 era «Si paga en efectivo sí hay un descuento, que se lo
  // confirman en el local». Manuel, 8-dic: «Solo pongamos que el precio es el
  // mismo con efectivo o tarjeta. O sea 25 % off para todos».
  descuentoEnEfectivo: null,
  precioIgualConCualquierPago:
    `En efectivo o transferencia es el mismo precio: el ${DESCUENTO_DE_SIEMPRE} % de descuento es para todos.`,
  // Pedido de Joaquín, 10-sep-2026, con su redacción palabra por palabra. Las
  // dos cosas que pidió con énfasis: que se entienda ADICIONAL, y que el
  // cliente sepa que tiene que mencionarlo en el local.
  beneficioDeRedes:
    "🎁 Y tiene un beneficio adicional por venir de nuestras redes sociales: además de los servicios "
    + "incluidos en la instalación de sus llantas, le obsequiamos una alineación + rotación "
    + "completamente GRATIS a los 10.000 km.\n\n"
    + "Cuando venga a realizar su compra, recuerde mencionar este beneficio a su asesor para que "
    + "pueda registrarlo. 🚗✅",
  // Familia 2-E (conv 21766, 20-sep): quien paga a distancia recibe «Un asesor
  // le confirma pago y envío por acá» en vez de la pregunta del local.
  vendeADistancia: true,
  serviciosQueOfrece: ["mantenimiento preventivo automotriz"],
  gentilicio: "quiteño",
  variedadDeEspanol: "Español natural de Ecuador",
  // Joaquín, 26-ago-2026: «que no pregunte cuántas quiere sino que solo cotice
  // 4 de una»; si el cliente dice otra cantidad, se vuelve a cotizar con esa.
  juegoCompleto: 4,
  // Depot vende Falken/Kenda/Winrun: la escalera de marcas (escalera-precio.json)
  // las conoce y manda; el escalón por precio es para catálogos multimarca.
  escalonPorPrecio: false,
  productosQueDerivaAlAsesor: [],
  asesorEnReglas: "Manuel",
  // El sesgo de Whisper, tal cual estaba en `domain/transcripcionEco.ts:23`.
  vocabularioDeMarcas: ["Kenda", "Falken", "Sunoco", "Eurolub", "Wildpeak"],
  // Black Friday de Depot, todo noviembre 2026 (Joaquín, 5-nov 13:36):
  // «60% de descuento en tu segunda llanta Falken o Kenda · 50% en ABC de
  // frenos y en alineación y balanceo · 40% en cambio de aceite · Revisión de
  // 7 puntos GRATIS». Manuel, 5-nov: las llantas pares de la cotización llevan
  // el 60 % sobre el precio de LISTA (6-nov: «es solo el 60 %», no encima del
  // −25 %); la tabla de servicios YA viene al 50 %
  // («Precio al 50% incluido iva»); la de aceites es PVP y se resta el 40 %.
  // Manuel, 24-nov-2026: el −25 % que Depot da siempre (antes venía escondido
  // en el «precio mínimo» del Interbot) pasa a ser una promoción con
  // interruptor; el precio de lista sale de Contífico, de la empresa que factura.
  descuentoDeSiempre: { nombre: "Descuento de siempre", porcentaje: DESCUENTO_DE_SIEMPRE },
  promocionDeTemporada: {
    nombre: "Black Friday",
    lema: "El Black Friday se vive TODO NOVIEMBRE",
    desde: "2026-11-01",
    hasta: "2026-11-30",
    segundaLlanta: { porcentaje: 60, marcas: ["FALKEN", "KENDA"] },
    // Manuel, 6-nov: «incluye el 25 % en Winrun» en el saludo de temporada.
    otrasLlantas: { porcentaje: 25, marcas: ["WINRUN"] },
    servicios: {
      porcentaje: 50,
      lista: [
        { servicio: "Alineación", vehiculo: "auto", precioPromoConIva: 20 },
        { servicio: "Alineación", vehiculo: "camioneta", precioPromoConIva: 30 },
        { servicio: "Balanceo", vehiculo: "auto", precioPromoConIva: 6 },
        { servicio: "Balanceo", vehiculo: "camioneta", precioPromoConIva: 5 },
        { servicio: "ABC de frenos", vehiculo: "auto", precioPromoConIva: 25 },
        { servicio: "ABC de frenos", vehiculo: "camioneta", precioPromoConIva: 35 },
        { servicio: "Enllantaje", vehiculo: "camioneta", precioPromoConIva: 10 },
        { servicio: "Enllantaje", vehiculo: "auto", precioPromoConIva: 3 },
      ],
    },
    productos: {
      porcentaje: 40,
      categoria: "cambio de aceite",
      lista: [
        { nombre: "EUROLUB DIESEL SAE 15W40 API CI4 24X1LT", pvpConIva: 8.35 },
        { nombre: "MTF FX 75W-85W", pvpConIva: 26.65 },
        { nombre: "HEAVY DUTY SHPD 15W40 4X5 GLN", pvpConIva: 73.53 },
        { nombre: "EURO LUB ALTO KM DIESEL SAE 25W60 API CF BALDE 5GL", pvpConIva: 156.09 },
        { nombre: "EURO LUB DIESEL SAE 15W40 API CI4 BALDE 5GL", pvpConIva: 164.76 },
        { nombre: "HEAVY DUTY SHPD 15W40 20 LT", pvpConIva: 272.54 },
        { nombre: "GEAR GL-4 HYPERFLOW LDZ 75W80 20 LTS CANECA", pvpConIva: 544.57 },
        { nombre: "GEAR GL-5 SUPERFLOW SAE 75W90 20 LTS CANECAS", pvpConIva: 406.39 },
        { nombre: "EURO LUB SYBLND SAE 5W30 CONVERTIDOR EN LITROS", pvpConIva: 10.21 },
        { nombre: "SYNTURO CROWN 5W20 4X5 GL", pvpConIva: 105.37 },
        { nombre: "SYNTURO XENON 5W40 4X5 LTS", pvpConIva: 93.98 },
        { nombre: "GEAR GL-4 HYPERFLOW LDZ 75W80 LTS CONVERTIDO", pvpConIva: 38.59 },
        { nombre: "GEAR GL-4 HYPERFLOW LDZ 75W80 12X1 LTS", pvpConIva: 38.59 },
        { nombre: "HEAVY DUTY SUPER HPD 5W30 LITROS", pvpConIva: 15.69 },
        { nombre: "SYNTURO CROWN 5W20 LITROS", pvpConIva: 28.38 },
        { nombre: "SUNOCO GEAR GL-5 SUPERFLOW SAE 75W90 LT", pvpConIva: 25.19 },
        { nombre: "SUNOCO GEAR SUPERFLOW SAE 75W90 LT CONVERTIDO", pvpConIva: 25.19 },
        { nombre: "15W40 LITRO SUNOCO", pvpConIva: 14.71 },
        { nombre: "GEAR GL-5 SAE 85W140 LITROS", pvpConIva: 11.10 },
        { nombre: "SYNTURO XENON 5W30 4X5 GL", pvpConIva: 90.70 },
        { nombre: "EURO LUB SYBLND SAE 5W30 SP C/J CAJA 6X1 GL", pvpConIva: 43.61 },
        { nombre: "SYNTURO XENON 5W30 12X1LT", pvpConIva: 18.11 },
      ],
    },
    gratis: ["Revisión de 7 puntos GRATIS"],
  },
};
