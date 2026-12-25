/**
 * Herramientas del agente (function calling con schemas Zod validados).
 * Las definiciones se convierten al formato de tools de OpenAI; Zod valida
 * los argumentos antes de ejecutar la lógica de negocio.
 *
 * Cada tool devuelve JSON en string; el agente redacta la respuesta al cliente.
 * El LLM extrae los datos, pero la lógica de negocio (búsqueda, precios, PDF)
 * es determinista — cero precios alucinados.
 */
import { MARCAS_DE_LLANTA_CONOCIDAS } from "../domain/marcasDeLlanta.js";
import { avisoDeMedidasDistintas } from "../domain/avisoDeMedidas.js";
import { esAcuseSimple, ofreceCotizarEn, preguntaCualLeCotizo, respondeQueSi, ultimaOfertaDeCotizar } from "../domain/ofertaAceptada.js";
import { anuncioDeLaConversacion } from "../services/anuncio.js";
import { lonasDelProducto, politicaDePagos } from "../domain/datosDelNegocio.js";
import { z } from "zod";
import { business } from "../config.js";
import { negocio, localPorNombre } from "../negocio/index.js";
import { identidadDeLaPieza } from "../negocio/identidad.js";
import { PREGUNTA_DE_CIERRE } from "../domain/preguntaPendiente.js";
import {
  catalogCandidates,
  catalogStatus,
  ensureCatalogReady,
  applyInterbotPrices,
  findByCode,
  searchAlternatives,
  searchByLabel,
  searchBySize,
  searchByRim,
  searchByText,
  searchWithLadder,
  type CatalogItem,
} from "../services/catalog.js";

import { aroDeLaMedidaDelCliente, aroDeMedida, enLaMedidaConfirmada, medidasEnPulgadasCercanas, normalizeCatalogText } from "../domain/catalog.js";
import { anchoYAro } from "../domain/anchoYAro.js";
import { arosDelCatalogo } from "../domain/aroProducto.js";
import { herramientasDeAros } from "./herramientasAros.js";
import {
  alcanzaParaVender, avisoStockCorto, minimoParaMostrar, nombraElStockAlCliente, recordatorioStockCorto, stockCortoParaElVendedor,
} from "../domain/stockCorto.js";
import { faltanteDeLaCotizacionVigente } from "../services/stockCorto.js";
import { confirmarPrecioDeMedida, precioDeVenta } from "../services/precioDeVenta.js";
import {
  buildQuote,
  lineaEn4x3,
  pngToQuotePdf,
  renderComparisonPdf,
  renderQuotePdf,
  type QuoteLine,
} from "../services/quotePdf.js";
import {
  buildCierreOpciones,
  cierreCortoDeLaCotizacion,
  buildComparisonCaption,
  buildComparisonMessageDetallado,
  buildCustomerOptionsMessageDetallado,
  textoDeLaCotizacion,
  buildStoreLinksBlock,
  buildVisitDayQuestion,
  buildStoreChoiceBlocks,
  buildVisitPlanQuestion,
  composeBlocks,
  ubicacionDelLocalUnico,
  warrantyForBrand,
} from "../services/quoteMessages.js";
import { porQueNoPasaPorElLocal } from "../services/dondeEstaElCliente.js";
import { dondeEstaElCliente } from "../domain/fueraDeCobertura.js";
import { hayQueElegirLocal } from "../domain/storeSelection.js";
import { varianteDelCierre } from "../domain/varianteAB.js";
import { anotarExposicion } from "../services/neumoPlan.js";
import { cierreSinVisita } from "../domain/compraADistancia.js";
import {
  appendMessage,
  logQuote,
  logQuoteArtifact,
  lastOutboundText,
  registrarCompromisoDeVisita,
  registrarMedidaQueNoCoincide,
  setExplicitStore,
  setStage,
  updateConversationFacts,
  type Conversation,
} from "../services/conversations.js";
import {
  applicableBenefitTexts,
  buildBenefitsBlockOnce,
  debeLlevarIncluyeEnTexto,
  requestsBenefitsAgain,
} from "../services/benefits.js";
import { brandProfilesForRender } from "../services/brandProfiles.js";
import { getAiConfig, getPiecesConfig, getStoreHours, horarioEnPalabras, esHoraExacta, localAbre, localAtiendeALaHora, motivoDelCierreEspecial, siguienteDiaAbierto } from "../services/settings.js";
import { researchVehicleFitment } from "../services/vehicleFitmentResearch.js";
import { arosDeCandidatos, arosDeMedidas, invitacionPorAroAmbiguo } from "../domain/fitmentResearch.js";
import { aroVigenteDeLaVisita, rangoDeAros } from "../domain/aros.js";
import {
  aroParaFitment, medidaEnDisputa, medidasDelMensaje, pideLaGuiaDeMedida, medidasEscritasPorElCliente, mediaMedidaVigente, respetanElAroDelCliente,
} from "../domain/medidaDelCliente.js";
import { localPorLaZonaDicha, nearestStore, resolveSector, ubicacionDadaPorElCliente } from "../domain/locations.js";
import {
  cargaAlcanza, direccionPedida, direccionVigente, equivaleAAlguna, equivalenciaEnPulgadas, esEquivalente, ordenarPorCercania, porQueNoEquivale, pulgadasEquivalentes,
  queCambiaConLaEquivalente, tallaDeAlLado,
  requisitoDeCarga, respetaDireccion,
} from "../domain/equivalencia.js";
import { hechoDePromocionPorCantidad, productoParaCantidad, textosDeRegalos, type PromocionPorCantidad, type RegaloDePromocion } from "../domain/promociones.js";
import { nombreConVigencia } from "../domain/preciosEspeciales.js";
import { avisoDeMedidaEnOpciones, LINEA_SIN_STOCK_EXACTO, siguientePasoPorMedidaDistinta } from "../domain/equivalenciaEnTexto.js";
import { CAMPO_EQUIVALENTES, equivalentesAMostrar, reglaDeMostrarEquivalentes } from "../domain/equivalentesPorMostrar.js";
import { CAMPO_SIN_STOCK, lineaDeMarcaPedida, REGLA_SIN_NO_HAY_VENDEDOR, reglaDeLasMasCercanas, type PedidoSinStock } from "../domain/sinNoHay.js";
import { esDeLaMarcaPedida, esLaMismaMarca } from "../domain/marcaPedida.js";
import { extractConventionalSizes, extractFlotationSizes, extractTireSizes, formatConventionalSize, formatFlotationSize, formatTireSize, parseTireSize, type TireSize, type FlotationSize, flotacionIncompleta, medidaCanonica, medidaGuardable } from "../domain/tireSize.js";
import { clienteNombro, marcaPreguntada, pidioCotizacionExplicita, ultimaMarcaPedida } from "../domain/consultaConRespaldo.js";
import { efectivoDeLaLlanta, extrasDeLaOpcionGuardada, promocionDeLaLlanta } from "../domain/preciosPorPago.js";
import { metadataDeLaListaMostrada } from "../domain/listaMostrada.js";
import { marcaPedidaQueSigueVigente } from "../domain/eleccionDelCliente.js";
import { armarLista, ordenDeLaLista, confirmacionDeLaOpcion, opcionPorPosicion, posicionElegida, preguntaDeLaLista, MAX_NUMERADA } from "../domain/listaDeOpciones.js";
import { escalonesDelConjunto, marcaNombradaEnLaMedida, marcasRechazadas, recomendacionDeLaMedida, type ModoDeRecomendacion } from "../domain/recomendacionPorMarca.js";
import { cotizarLaUnicaDeUnaVez, laNombradaConCantidad, ultimoTurnoDelBot } from "../domain/cotizarLaUnica.js";
import { aceptaLaOferta, consienteEsta, type OfertaDeCotizar } from "../domain/ofertaVigente.js";
import { pideFotos } from "../domain/preguntaDirecta.js";
import { esLlantaDeCarga, pideLlantaDeCarga } from "../domain/llantaDeCarga.js";
import { leerOfertaVigente } from "../services/ofertaVigente.js";
import { traeMarcaDelMenu, autorizaCotizacionEnEsteTurno, canGenerateFinalQuote, cantidadParaPrepararOpciones, describeUso, escalonesDeOpciones, pideAlternativaMasBarata, pideRecomendacion, respuestaDePreferencia, pideOpcionesNoCotizacion } from "../domain/salesIntent.js";
import { equivalenteSinConsentimiento, preguntaDeEquivalente } from "../domain/equivalentePendiente.js";
import { lineaDeCotizacion } from "../services/lineaDeCotizacion.js";
import { medidasAjenasDelChat } from "../services/medidaAjena.js";
import { aroConSuMedio, aroDadoPorElCliente, medidaParaElSello, medidaNoDada, medidasDelAro } from "../domain/medidaConfirmada.js";
import { eleccionDeLaVitrina } from "../domain/eleccionDeVitrina.js";
import { cantidadDelTexto, esLaListaNumerada, pideVerOpciones } from "../domain/salesIntent.js";
import { getTirePatternProfile } from "../domain/tireKnowledge.js";
import {
  catalogoDeTipos, escalonDeMarca, infoTipo, normalizarTipo, ordenDeMarca, tipoDeProducto, usoDelModelo,
} from "../domain/tireTypes.js";
import { ejemplosDeLaEscalera, nivelDeLinea, ordenDeNivel, reglasEscalera } from "../domain/escalera.js";
import { separarPorUso, sinAvisoDeMas, tiposCompatibles, usoDeLosTextos, usoDeclarado, type UsoDeclarado } from "../domain/usoYTipo.js";
import { condicionesDelRespaldo, costoPorKm, respaldoCompleto, respaldoDeMarca } from "../domain/respaldoMarcas.js";
import { politica } from "../negocio/politica.js";
import { pedidoDeMedidaSinDatos } from "../services/aperturaCorta.js";
import { ERROR_GUIA_SIN_PEDIRLA } from "../domain/aperturaCorta.js";
import { fichaDeModelo, lonasPorCodigo } from "../domain/conocimientoProducto.js";
import {
  debeBloquearReenvio, JUEGO_COMPLETO, medidaDesdeContenido, opcionesQueAlcanzan, tipoQueFiltraLaBusqueda, tipoSolicitadoEn,
} from "../domain/opcionesCandados.js";
import { aroDeLaMedida, medidasEnTexto, medidaEstaPedida, medidasDeProductos, medidasPermitidas, mensajesDeLaVisitaActual } from "../domain/medidaPedida.js";
import { ahorroDeLaCotizacion } from "../domain/ahorro.js";
import { CAMPO_PRECIO_POR_LLANTA_SIN_PROMO, cantidadParaLaCuenta, precioDelProducto, promocionVigente, segundaLlantaDe } from "../domain/promocionDeTemporada.js";
import { cantidadDelCliente } from "../services/lineasConPromo.js";
import { avisoDeCantidad, cantidadValidaDeLaFicha, esCantidadInusual } from "../domain/cantidadGrande.js";
import { claseDeVehiculoEnTexto, TIPOS_DE_CAMIONETA } from "../domain/claseDeVehiculo.js";
import { medidaEnDisputaDelPedido, medidasDelPedido } from "../services/medidasDelPedido.js";
import { sendImage, sendPdf } from "../wa/client.js";
import {
  renderCompareImage,
  renderMedidaGuideImage,
  renderOptionsImage,
  renderQuoteImage,
  toRenderLine,
} from "../render/quoteImage.js";
import { sql } from "../db/client.js";
import { cancelPendingFollowUps, createBotAlert, scheduleConversationFollowUps } from "../services/followUps.js";
import { attachDiscountOfferToQuote, getActiveDiscountOffer, materializePendingDiscount } from "../services/discountOffers.js";
import { calculateDiscount } from "../domain/discounts.js";
import { notifyAdvisor } from "../services/advisorNotifications.js";
import { avisarVisitaComprometida, etiquetaVisita } from "../services/visitAlerts.js";
import { emitirCuponDeConfirmacion } from "../services/coupons.js";
import { franjaHoraria } from "../domain/diasEnEspanol.js";
import { esSoloPresenciaEnLaCiudad } from "../domain/customerCommitment.js";
import { esElDiaDeLaVisita, fechaParaAgendar } from "../domain/fechaDeVisita.js";
import type { StoreHours } from "../services/settings.js";
import { resendLatestQuoteImage } from "../services/directSalesRoutes.js";
import { restriccionesDeLlanta, violaRestriccionesDeLlanta } from "../domain/restriccionesLlanta.js";
import type { CandidatoFitment } from "../domain/fitmentResearch.js";
import type { FitmentResearchResult } from "../services/vehicleFitmentResearch.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";

export interface AgentContext {
  conversation: Conversation;
  customerPhone: string;
  customerName?: string;
  currentUserText: string;
  /** La ruta directa que llama a la herramienta manda su propio texto, no `mensaje_para_enviar`. */
  descartaElTexto?: boolean;
  /**
   * El mensaje NUESTRO que el cliente citó con el reply de WhatsApp, ya
   * resuelto a texto. Null/ausente cuando no hubo reply: ahí se vuelve a la
   * heurística de «lo último que dijimos». Ver `outboundTextByWaMessageId`.
   */
  mensajeCitado?: string | null;
  /** Fase elegida para este turno; puede retroceder sin mover el Kanban guardado. */
  faseOperativa?: Conversation["stage"];
  /** El mensaje actual aceptó una oferta comercial hecha en el turno anterior. */
  aceptoOfertaComercial?: boolean;
  /** El mensaje actual aceptó específicamente una oferta de cotización. */
  aceptoCotizacion?: boolean;
  /**
   * Opciones (2 o 3) de un menú de cotizar que el cliente no contestó todavía
   * (`ofertaAceptada.menuDeCotizarAbierto`); 0 o ausente si no hay. Con menú
   * abierto, solo ELEGIR autoriza `generar_cotizacion` (auditoría 19-oct, familia 2).
   */
  menuSinElegir?: number;
  /**
   * La oferta de cotizar que este turno hizo y ya sabe nombrar (la equivalente
   * con su código, el menú con sus opciones). Se guarda como hecho al enviar
   * (`services/ofertaVigente.ts`); el «sí» del turno siguiente la lee de ahí.
   */
  ofertaDelTurno?: OfertaDeCotizar | null;
  /** `preparar_opciones` entregó una recomendación con precio en este turno:
   *  la cotización de 4 sale sola, sin pedir permiso (Manuel, 31-ago). */
  recomendacionEntregada?: boolean;
  /**
   * La medida en juego la dedujo el bot (por vehículo o por aro) y el cliente
   * no la escribió ni la mandó en foto. Con esto puesto se muestran opciones
   * pero NO se cotiza: se pide la medida (Manuel, 1-sep, conv 13862).
   * Lo calcula `agent.ts` con `medidaConfirmadaPorCliente`.
   */
  medidaSinConfirmar?: boolean;
  /**
   * Sprint 3 (F-04): la ficha tiene el vehículo que dijo el cliente. Sin él, la
   * lámina no puede cerrar con «Estas son las que más se usan en su vehículo»
   * (solo con `politica.aperturaCorta`). Lo calcula `agent.ts`.
   */
  vehiculoEnFicha?: boolean;
  /** Medidas que nombró en una pregunta anterior y no son las de su carro (`domain/medidaAjena.ts`). */
  medidasAjenas?: string[];
  /** Las de fábrica del carro que nombró sin dar su medida (`domain/medidasDelVehiculo.ts`). */
  medidasDelVehiculo?: string[];
  /** Esas medidas ya dichas: «Su Hyundai Tucson 2021 puede llevar…». */
  fraseDeSuVehiculo?: string | null;
  /** La intención activa es un servicio fuera del catálogo de llantas. */
  consultaFueraDeCatalogo?: boolean;
  /**
   * El agente no pudo contestar este turno (el proveedor de IA falló, el modelo
   * devolvió vacío o el turno reventó). Lo marca `agent.ts`; con esto puesto,
   * que salga la disculpa NO cuenta como «el bot respondió» para soporte.
   */
  turnoFallido?: boolean;
  comparedThisTurn?: boolean;
  resumedFromHuman?: boolean;
  discountNotice?: { source: "pending" | "offer"; id: number };
  storeHours?: StoreHours;
  /**
   * Lo que el bot HIZO este turno: cada herramienta con sus argumentos y un
   * recorte del resultado. Lo llena el loop del agente y lo lee el Ángel
   * Guardián — sin esto, el guardián solo ve lo que el bot DICE, y un «no
   * aparece en catálogo» tras una búsqueda mal escrita se le pasa entero
   * (Wildpeak A/T4W, 14-ago).
   */
  toolTrace?: Array<{ herramienta: string; argumentos: string; resultado: string }>;
  /** Código de la llanta cuya foto propia sale después del texto del turno (chat 2979). */
  fotoDelProducto?: string;
  /**
   * El último mensaje del bot preguntó el día (o el local) de la visita: la
   * misma señal que usa el pipeline (`respondeAlDiaDeLaVisita`). Sin ella, un
   * número suelto («las 4») no se lee como día del mes en `agendar_visita`.
   */
  respondiendoAlDia?: boolean;
  /** Hora del último mensaje del cliente que atiende ESTE turno. Ver `getHistory`. */
  recibidoHasta?: Date;
}

export interface AgentTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
  execute(args: unknown): Promise<string>;
}

/** El candado de la medida que era de otra pregunta: null si se puede usar. */
function errorDeMedidaAjena(ctx: AgentContext, medida: string | null | undefined): string | null {
  if (!medida || !ctx.medidasAjenas?.length || !medidaEstaPedida(medida, ctx.medidasAjenas)) return null;
  // Si resulta que su carro sí la usa, vale.
  // (`medidaEstaPedida` con la lista vacía dice que sí: sin medidas conocidas no se pregunta.)
  if (ctx.medidasDelVehiculo?.length && medidaEstaPedida(medida, ctx.medidasDelVehiculo)) return null;
  if ((ctx.toolTrace ?? []).some((t) => t.herramienta === "fitment_vehiculo" && t.resultado.includes(medida))) return null;
  return JSON.stringify({
    error: "medida_de_otra_pregunta",
    regla: `${medida} es de una pregunta anterior del cliente, que después dijo que no sabe la medida de su carro: no se la muestres ni se la cotices. `
      + "Llama fitment_vehiculo con su vehículo, dile qué medidas usa y pídele que confirme la suya.",
  });
}

function defineTool<T extends z.ZodTypeAny>(input: {
  name: string;
  description: string;
  schema: T;
  run: (args: z.output<T>) => Promise<string>;
}): AgentTool {
  return {
    type: "function",
    function: {
      name: input.name,
      description: input.description,
      parameters: z.toJSONSchema(input.schema) as Record<string, unknown>,
    },
    // NADA que pase por aquí puede lanzar (16-ago).
    //
    // Antes esto era `input.run(input.schema.parse(args))`. Los dos pedazos
    // lanzaban y nadie los capturaba: ni el bucle del agente, ni runAgent, ni
    // el handler del webhook — la excepción moría en un console.error del
    // pipeline y el cliente se quedaba sin ninguna respuesta y sin alerta al
    // asesor.
    //
    // 1) `parse` → `safeParse`. El modelo no está obligado a cumplir el
    //    esquema (no se manda `strict: true`), y además `parseArguments`
    //    devuelve {} cuando los argumentos vienen truncados por
    //    max_completion_tokens: con eso, toda tool con campos requeridos
    //    lanzaba ZodError garantizado. Ahora el error vuelve al modelo como
    //    resultado de tool, que es algo que sabe leer y corregir en la
    //    siguiente ronda.
    // 2) `run` también se envuelve: dentro hay Postgres, la API del Interbot,
    //    WheelSize y buildQuote — que lanza a propósito cuando un descuento
    //    ya no cabe en el total.
    execute: async (args) => {
      const parsed = input.schema.safeParse(args);
      if (!parsed.success) {
        const detalle = parsed.error.issues
          .map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`)
          .join("; ");
        return JSON.stringify({
          error: `Argumentos inválidos para ${input.name} — ${detalle}. Corrígelos y vuelve a llamarla; si no puedes, sigue el turno por otro camino.`,
        });
      }
      try {
        return await input.run(parsed.data);
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        console.error(`❌ La herramienta ${input.name} falló:`, mensaje);
        return JSON.stringify({
          error: `La herramienta ${input.name} no pudo completarse (${mensaje}). No la repitas igual: avanza con lo que ya sabes, pide el dato que falte o deriva al asesor.`,
        });
      }
    },
  };
}

/**
 * Los nombres de los locales, como opciones cerradas para el contrato de
 * herramientas que ve el modelo.
 *
 * Estaban escritos los dos nombres de Depot, a mano, en dos
 * herramientas: el modelo de otro cliente no habría podido nombrar sus propios
 * locales. Sigue siendo una lista cerrada a propósito —así el modelo no puede
 * inventarse una sucursal— pero la lista la pone el perfil.
 */
const NOMBRES_DE_LOCAL = negocio.locales.map((local) => local.nombre) as [string, ...string[]];

/**
 * «¿Le queda mejor Cumbayá o Quito Sur para pasar a verlas?» — el cierre de una
 * cotización que sigue vigente cuando el cliente todavía no eligió local.
 *
 * Con un solo local no hay nada que elegir y se pregunta directamente el día.
 */
const PREGUNTA_DE_LOCAL_PARA_VER =
  negocio.locales.length >= 2
    ? `¿Le queda mejor ${negocio.locales.map((local) => local.nombreCorto).join(" o ")} para pasar a verlas?`
    : "¿Qué día le queda bien pasar a verlas?";

/**
 * ¿El mensaje de este turno habla de DÓNDE? Decide si se vuelve a resolver el
 * local en vez de reusar el guardado.
 *
 * Además de las palabras genéricas, cada local aporta las suyas: para Depot,
 * «cumbaya», «quito» y «sur» —que es lo que estaba escrito a mano acá—, y para
 * otro cliente, las que traiga su perfil. Los nombres van por
 * `comoLoNombran`/`comoLoNombranAlElegir`, que es donde vive esa verdad.
 */
const HABLA_DE_UBICACION = new RegExp(
  [
    /\b(?:ubicacion|direcci[oó]n|local|sector|vivo|estoy|pin)\b/.source,
    ...negocio.locales.flatMap((local) =>
      [local.comoLoNombran.source, local.comoLoNombranAlElegir?.source].filter(
        (fuente): fuente is string => Boolean(fuente),
      ),
    ),
  ].join("|"),
  "i",
);

function storeSchedule(name: string, hours?: StoreHours): string {
  if (!hours) return business.schedule;
  // POR LOCAL, no por dicotomía. Antes era `name.includes("Cumbayá") ? … : …`,
  // así que con un tercer local todo lo que no dijera «Cumbayá» habría salido
  // con el horario de Quito Sur.
  const local = localPorNombre(negocio, name);
  const schedule = local ? hours[local.claveHorario] : undefined;
  if (!schedule) return business.schedule;
  return horarioEnPalabras(schedule);
}

/** Cómo se le nombra al cliente cada escalón de marca. */
const ESCALONES = ["premium", "equilibrio", "equilibrio", "economica"] as const;

/**
 * EL ESCALÓN POR PRECIO (Sprint 4, R-17), para un cliente multimarca cuyas
 * marcas la escalera no conoce (`politica.escalonPorPrecio`; Depot `false`).
 *
 * Con ~10 marcas sin escalera, `escalonDeMarca` mandaba todas al mismo cajón
 * («fuera de la lista») y las tres opciones salían como una sola, o tres
 * «equilibrio». Acá el escalón sale del PRECIO dentro del conjunto que se está
 * mostrando: tercil alto = premium, medio = equilibrio, bajo = económica. Se
 * cuenta sobre precios DISTINTOS, así que nunca hay dos escalones iguales con
 * tres precios distintos, y con dos precios quedan premium y económica.
 *
 * Los escalones del último conjunto viven a nivel de módulo (`ESCALON_POR_PRECIO`
 * por objeto y `ESCALON_POR_CODIGO` para lo que ve el modelo) porque
 * `tresOpciones`, `escalonDe`, `etiquetaEscalon` y `toolItem` conservan sus
 * firmas. Se recalculan en cada llamada (sincrónica) y antes de mapear.
 */
const ESCALONES_POR_PRECIO = ["premium", "equilibrio", "economica"] as const;
let ESCALON_POR_PRECIO = new WeakMap<object, number>();
const ESCALON_POR_CODIGO = new Map<string, (typeof ESCALONES_POR_PRECIO)[number]>();
/** Mientras `escaleraPorUso` fija los escalones del conjunto completo, `tresOpciones` no los recalcula por partes. */
let conjuntoFijado = false;

function escalonesPorPrecio<T extends { minimumPriceWithTax: number }>(productos: readonly T[]): Map<T, number> {
  const precios = [...new Set(productos.map((p) => p.minimumPriceWithTax))].sort((a, b) => b - a);
  const n = precios.length;
  const escalonDelPrecio = (precio: number): number => {
    if (n <= 1) return 1;
    const rango = precios.indexOf(precio);
    if (n === 2) return rango === 0 ? 0 : 2;
    return Math.min(2, Math.floor((rango * 3) / n));
  };
  return new Map(productos.map((p) => [p, escalonDelPrecio(p.minimumPriceWithTax)]));
}

/** Fija los escalones por precio de ESTE conjunto para lo que viene después (escalonDe, toolItem). */
function fijarEscalonesPorPrecio<T extends { minimumPriceWithTax: number }>(productos: readonly T[]): void {
  ESCALON_POR_PRECIO = new WeakMap();
  ESCALON_POR_CODIGO.clear();
  for (const [p, escalon] of escalonesPorPrecio(productos)) {
    ESCALON_POR_PRECIO.set(p, escalon);
    const codigo = (p as { code?: unknown }).code;
    if (typeof codigo === "string") ESCALON_POR_CODIGO.set(codigo, ESCALONES_POR_PRECIO[escalon]);
  }
}

/**
 * Etiqueta del escalón para UNA llanta concreta: primero por línea (la
 * escalera del 13-ago distingue las Kenda intermedias de las de entrada) y,
 * si la línea no está clasificada, por marca como siempre.
 */
function etiquetaEscalon(brand: string, design: string): (typeof ESCALONES)[number] {
  const nivel = nivelDeLinea(brand, design);
  if (nivel === "PREMIUM") return "premium";
  if (nivel === "INTERMEDIA") return "equilibrio";
  if (nivel === "ECONOMICA") return "economica";
  return ESCALONES[Math.min(escalonDeMarca(brand), ESCALONES.length - 1)];
}

/**
 * Deja UNA opción por escalón de marca, la más barata disponible de cada uno.
 *
 * El cliente pidió mandar 3 y no 6: «así ni le confundimos tanto al mijin».
 *
 * OJO con lo que hace y lo que NO hace: PREFIERE lo disponible dentro de cada
 * escalón, pero no excluye lo agotado. Si un escalón de marca solo tiene
 * agotadas, sale una agotada — a propósito, porque `buscar_por_aro_y_tipo`
 * quiere mostrar que la marca existe en ese aro aunque haya que encargarla.
 * Quien necesite garantizar stock tiene que filtrar ANTES de llamar (ver
 * `conStock`); confiar en esta función para eso fue el bug del 7-ago.
 */
/**
 * Escalón (0 = premium) de UN producto. La LÍNEA manda sobre la marca (escalera
 * 13-ago): una Kenda KR628 es intermedia y una KR203 es económica; meterlas al
 * mismo cajón «Kenda» dejaba escaleras con dos del mismo nivel y ninguna
 * económica real. Es la misma cuenta de `etiquetaEscalon`, en número.
 */
function escalonDe(p: { brand: string; design: string }): number {
  if (politica.escalonPorPrecio) return ESCALON_POR_PRECIO.get(p) ?? 1;
  const nivel = nivelDeLinea(p.brand, p.design);
  return nivel ? ordenDeNivel(nivel) : escalonDeMarca(p.brand);
}

function tresOpciones<T extends { brand: string; design: string; minimumPriceWithTax: number; availability: string }>(
  productos: readonly T[],
): T[] {
  if (politica.escalonPorPrecio && !conjuntoFijado) fijarEscalonesPorPrecio(productos);
  const porEscalon = new Map<number, T>();
  for (const p of productos) {
    const escalon = escalonDe(p);
    const actual = porEscalon.get(escalon);
    const mejorQue = (a: T, b: T) => {
      const disp = (x: T) => (x.availability === "available" ? 0 : x.availability === "check" ? 1 : 2);
      if (disp(a) !== disp(b)) return disp(a) < disp(b);
      return a.minimumPriceWithTax < b.minimumPriceWithTax;
    };
    if (!actual || mejorQue(p, actual)) porEscalon.set(escalon, p);
  }
  return [...porEscalon.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => p);
}

/**
 * La escalera del MENÚ (costo / equilibrio / premium) respetando el uso que el
 * cliente declaró: el TIPO primero, el precio después (regla 1 de
 * `escalera-precio.json`). Es la única entrada para armar un menú con uso
 * conocido; `tresOpciones` sigue siendo la escalera pura por escalón.
 *
 * Con dos o más compatibles vendibles, el menú sale SOLO de ellos. Con menos,
 * se completa con otros tipos —nunca los que no van para ese uso: M/T para
 * ciudad— y `avisoTipo` lo dice; jamás en silencio (familia del 21-sep-2026).
 * Sin uso declarado equivale a `tresOpciones`. NO oculta tipos de lo que ve el
 * modelo: eso es `recorteConEscalera`, que no se toca.
 */
function escaleraPorUso<T extends { code: string; brand: string; design: string; name?: string; minimumPriceWithTax: number; availability: string; stock: number }>(
  productos: readonly T[],
  uso: UsoDeclarado | null,
): { opciones: T[]; avisoTipo: string | null } {
  const separado = separarPorUso(productos, uso, (p) => normalizarTipo(tipoDeProducto(p.code, p.design, p.name) ?? ""));
  // Con escalón por precio, los escalones se cuentan sobre lo que se va a
  // mostrar: los compatibles si alcanzan solos, o todos si hay relleno. Así
  // compatibles y relleno nunca repiten escalón entre sí.
  if (politica.escalonPorPrecio) {
    fijarEscalonesPorPrecio(separado.avisoTipo ? productos : separado.compatibles);
    conjuntoFijado = true;
  }
  try {
    const base = tresOpciones(separado.compatibles);
    if (!separado.avisoTipo) return { opciones: base, avisoTipo: null };
    // El relleno solo cubre los escalones que los compatibles dejaron vacíos.
    const cubiertos = new Set(base.map(escalonDe));
    const relleno = tresOpciones(separado.otros).filter((p) => !cubiertos.has(escalonDe(p)));
    return {
      opciones: [...base, ...relleno].sort((a, b) => escalonDe(a) - escalonDe(b)),
      avisoTipo: separado.avisoTipo,
    };
  } finally {
    conjuntoFijado = false;
  }
}

/**
 * Recorta la lista que se le manda al modelo SIN perder ningún escalón.
 *
 * `buscar_llanta` devolvía `exact.slice(0, 8)` más 5 alternativas: 1.097 tokens
 * medidos, en un bloque que se paga a tarifa plena (va detrás del corte del
 * caché) y que además entra al historial de todas las iteraciones siguientes.
 * Y su propio `siguiente_paso` le ordena al modelo usar «máximo 3 códigos»:
 * se pagaban trece productos para que eligiera tres.
 *
 * Un `slice` más corto se podía comer un nivel entero de la escalera, así que
 * primero se reserva el mejor de cada escalón (la misma regla que usa
 * `tresOpciones`) y solo después se rellena con el resto en su orden original.
 * Resultado: nunca devuelve menos variedad de niveles que antes, y en la
 * práctica devuelve más, porque `tresOpciones` mira la lista COMPLETA y no
 * solo los ocho primeros.
 */
function recorteConEscalera<T extends { code: string; brand: string; design: string; name?: string; minimumPriceWithTax: number; availability: string; stock: number }>(
  productos: readonly T[],
  tope: number,
): T[] {
  // Con escalón por precio, el conjunto que ve el modelo es la lista completa
  // aunque no haya que recortarla: así cada opción lleva su escalón.
  if (politica.escalonPorPrecio) fijarEscalonesPorPrecio(productos);
  if (productos.length <= tope) return [...productos];
  const elegidos = tresOpciones(productos).slice(0, tope);
  for (const p of productos) {
    if (elegidos.length >= tope) break;
    if (!elegidos.includes(p)) elegidos.push(p);
  }
  // NINGÚN TIPO vendible se queda fuera, aunque se pase del tope. 1-sep
  // (conv 13645): en 265/65R17 el escalón «intermedia» lo ganó la KR50 H/T y
  // el «económico» la Maxclaw R/T — la KR28 A/T (89 unidades) perdió los dos
  // por precio y quedó invisible junto con la KR608 A/T (74). El modelo
  // respondió «no hay A/T» y el guardián lo confirmó con la misma lista
  // recortada. La escalera compara precio dentro del escalón; el TIPO es otra
  // dimensión y se garantiza aparte: de cada tipo con stock para el juego
  // presente en la lista COMPLETA entra su mejor representante (el más
  // barato entre los que alcanzan para el juego).
  const tipoDe = (p: T) => normalizarTipo(tipoDeProducto(p.code, p.design, p.name) ?? "");
  // «Stock para el juego» = `minimoParaMostrar` (con stock único, una basta).
  const alcanza = (p: T) => p.stock >= minimoParaMostrar(JUEGO_COMPLETO);
  const cubiertos = new Set(
    elegidos.filter(alcanza).map(tipoDe).filter(Boolean),
  );
  for (const p of productos) {
    if (!alcanza(p)) continue;
    const tipo = tipoDe(p);
    if (!tipo || cubiertos.has(tipo)) continue;
    const mejor = productos
      .filter((q) => alcanza(q) && tipoDe(q) === tipo)
      .sort((a, b) => a.minimumPriceWithTax - b.minimumPriceWithTax)[0];
    if (mejor && !elegidos.includes(mejor)) elegidos.push(mejor);
    cubiertos.add(tipo);
  }
  // Se devuelve en el orden original del catálogo, que ya viene ordenado por
  // coincidencia y disponibilidad; la escalera decide QUIÉN entra, no en qué
  // orden se presenta.
  return productos.filter((p) => elegidos.includes(p));
}

/**
 * Con la regla por marca (Competimotor) el conjunto lo elige la marca, no el
 * precio: el escalón que ve el modelo es solo el nombre de «la más cara / del
 * medio / la más barata» DENTRO de ese conjunto (`escalonesDelConjunto`), así
 * nunca hay dos «premium» en la misma lámina.
 */
function fijarEscalonesDelConjunto<T extends { code: string; minimumPriceWithTax: number }>(productos: readonly T[]): void {
  ESCALON_POR_PRECIO = new WeakMap();
  ESCALON_POR_CODIGO.clear();
  const indice = { premium: 0, equilibrio: 1, economica: 2 } as const;
  for (const [codigo, escalon] of escalonesDelConjunto(productos)) {
    ESCALON_POR_CODIGO.set(codigo, escalon);
    const p = productos.find((x) => x.code === codigo);
    if (p) ESCALON_POR_PRECIO.set(p, indice[escalon]);
  }
}

/** Para las pruebas de la escalera (`test/escaleraPorPrecio.test.ts`): mismas funciones, sin cambiar firmas. */
export const escaleraParaPruebas = {
  escalonesPorPrecio,
  tresOpciones,
  escaleraPorUso,
  recorteConEscalera,
  escalonDe,
  /** El `escalon` que `toolItem` le muestra al modelo con escalón por precio. */
  escalonVisible: (codigo: string) => ESCALON_POR_CODIGO.get(codigo) ?? null,
};

/**
 * Búsqueda por ARO en el catálogo real, con filtro opcional por tipo.
 *
 * Vivía dentro de `buscar_por_aro_y_tipo`. Se sacó porque el candado de
 * `fitment_vehiculo` necesita exactamente esto: cuando la investigación del
 * vehículo no da medida, el aro que dijo el cliente es lo único que queda para
 * ofrecerle algo real del stock. Una sola implementación = un solo criterio de
 * qué hay en un aro y cuáles tres se muestran.
 *
 * Quien la llame debe haber hecho `ensureCatalogReady()` antes.
 */
function opcionesEnAro(aro: number, tipo: string | null, medidaConfirmada?: string | null, soloDeCamioneta = false, uso: UsoDeclarado | null = null, ancho: number | null = null, dicho: readonly (string | null | undefined)[] = []): {
  pedido: string | null;
  enElAro: CatalogItem[];
  delTipo: CatalogItem[];
  seleccion: CatalogItem[];
  /** Se salió del uso declarado para completar el menú (ver `escaleraPorUso`). Null = no. */
  avisoTipo: string | null;
  /** La medida de la ficha, y solo si es de ESTE aro. Null = no manda aquí. */
  suMedida: string | null;
  /** Tiene medida confirmada en este aro y de ese tipo no hay NADA en ella. */
  sinTipoEnSuMedida: boolean;
  /** Y en el aro no queda ninguna de otra medida que le calce (diámetro ±3 %). */
  sinEquivalenteQueCalce: boolean;
} {
  const pedido = tipo ? normalizarTipo(tipo) : null;
  // Se busca por aro en el catálogo real y se filtra por el tipo que dice la
  // base del cliente; el tipo NO viene de Contífico.
  // TODO el aro, sin tope: `searchByText("R17", 60)` puntuaba, ordenaba y
  // cortaba en 60, y en el aro 17 (102 productos) dejaba fuera 43 — los caros
  // y los de camioneta. Encima el filtro por `size.rim` descartaba las medidas
  // en pulgadas, que no tienen medida métrica. Conv 18016: por eso el bot negó
  // una M/T que tenía en stock y la encontró un minuto después por otra puerta.
  // EL ANCHO PEDIDO FILTRA ANTES DE ARMAR LA ESCALERA (R-25, demo del 4-nov,
  // 28:14): «235 rin 15» mostraba 205/65, 185/65 y 195/55 — las económicas del
  // aro entero. Con ancho, solo las de ese ancho entran al menú; quien llama
  // decide qué decir si no queda ninguna (los anchos cercanos que sí hay).
  // La medida en pulgadas que el negocio vende como la suya (Competimotor:
  // 30X9.5R15 = 235/75R15, `equivalenciasEnPulgadas`) no tiene ancho en mm y
  // el filtro la sacaba: entra igual, y la escalera la trata como equivalente.
  // La lista de pedido (Competimotor) se asoma según su medida, su ancho y el tipo pedido.
  const delAro = searchByRim(aro, { tipo: pedido, medida: medidaConfirmada ?? null, ancho, dicho });
  const enElAro = ancho === null
    ? delAro
    : delAro.filter((item) => item.size?.width === ancho || equivalenciaEnPulgadas(medidaConfirmada, item.sizeLabel));
  // Sin tipo pedido pero con una camioneta sobre la mesa, el aro se filtra a
  // lo que una camioneta monta. Ver `domain/claseDeVehiculo.ts`.
  const delTipo = pedido
    ? enElAro.filter((item) => normalizarTipo(tipoDeProducto(item.code, item.design, item.name) ?? "") === pedido)
    : soloDeCamioneta
    ? enElAro.filter((item) => TIPOS_DE_CAMIONETA.includes(normalizarTipo(tipoDeProducto(item.code, item.design, item.name) ?? "")))
    : enElAro;
  // Su medida le gana al aro (25-ago). El aro se compara aparte y a propósito:
  // si el cliente CAMBIÓ de rines —el caso que esta misma herramienta invita a
  // atender— su medida vieja ya no aplica, y filtrar por ella dejaría la
  // búsqueda en cero. Fuera de ese caso, lo que él confirmó manda sobre el aro.
  // Con lista de pedido también manda una convencional de carga («5.50R13»).
  const aroDeSuMedida = politica.listaDePedido ? aroDeLaMedidaDelCliente(medidaConfirmada) : aroDeMedida(medidaConfirmada);
  const suMedida = aroDeSuMedida === aro ? medidaConfirmada ?? null : null;
  // «Con stock» es parte del requisito: si en su medida el tipo existe pero
  // TODO está agotado, quedarse ahí dejaría al cliente con una sola opción
  // incotizable (generar_cotizacion bloquea agotadas) y le esconderíamos las
  // equivalentes vendibles del aro. Agotado en su medida = como si no hubiera.
  // Su medida en pulgadas (Competimotor: 30X9.5R15 para 235/75R15) cuenta como
  // la suya: es la misma llanta escrita de otra forma para el negocio. Conv
  // 469: la M/T con 8 unidades estaba ahí y la métrica solo tenía 4 y 2.
  const enSuMedida = conStock([
    ...enLaMedidaConfirmada(delTipo, suMedida),
    ...(suMedida ? delTipo.filter((item) => equivalenciaEnPulgadas(suMedida, item.sizeLabel)) : []),
  ]);
  // CUANDO LA SELECCIÓN SALE DEL ARO Y NO DE SU MEDIDA, ES UNA EQUIVALENTE Y
  // TIENE QUE MONTAR.
  //
  // La escalera elige por precio, y en un aro la más barata es la más angosta,
  // o sea lo más lejano a lo que el cliente pidió. Conv 17831 (9-sep): pidió
  // 285/75R16 A/T y recibió 215/65R16, 245/70R16 y 235/70R16 — entre 10 y 18 %
  // menos de diámetro exterior — porque eran las económicas de cada marca.
  //
  // Su propia medida sale de la lista de equivalentes: si llegamos acá es
  // porque en ella no había nada vendible, y una agotada no es una opción
  // (`generar_cotizacion` la bloquea). Lo que queda son las de OTRAS medidas
  // que de verdad le calzan, de la más parecida a la menos.
  // Ver `domain/equivalencia.ts`.
  const deSuMedida = new Set(enLaMedidaConfirmada(delTipo, suMedida).map((item) => item.code));
  const equivalentes = ordenarPorCercania(
    delTipo.filter((item) => !deSuMedida.has(item.code)),
    medidaConfirmada ?? null,
  );
  // La marca que nombró, si salió de la lista de pedido, no se pierde entre las demás.
  const deLaMarcaPedida = enSuMedida.filter((item) => item.deLaListaDePedido && clienteNombro(dicho, item.brand)
    && !enSuMedida.some((p) => !p.deLaListaDePedido && clienteNombro(dicho, p.brand)));
  const deDondeElegir = deLaMarcaPedida.length ? deLaMarcaPedida : enSuMedida.length ? enSuMedida : equivalentes;
  // Un tipo pedido EXPLÍCITO ya filtró `delTipo`: el uso solo manda sin él.
  const menu = escaleraPorUso(deDondeElegir, pedido ? null : uso);
  return {
    pedido: pedido || null,
    enElAro,
    delTipo,
    // Con algo vendible en su medida, la selección sale SOLO de ahí; si no
    // hay, se cae al aro completo — pero eso deja de ser silencioso
    // (`sinTipoEnSuMedida`).
    seleccion: menu.opciones,
    avisoTipo: menu.avisoTipo,
    suMedida,
    sinTipoEnSuMedida: Boolean(suMedida) && !enSuMedida.length,
    /** Hay de ese tipo en el aro, pero ninguna que le calce a su medida. */
    // Solo cuando SÍ hay de ese tipo en el aro: sin nada del tipo la respuesta
    // es la de siempre («no hay de ese tipo acá»), que dice otra cosa.
    sinEquivalenteQueCalce:
      Boolean(suMedida) && delTipo.length > 0 && !enSuMedida.length && !equivalentes.length,
  };
}

/** Aros que existen en el mercado ecuatoriano; fuera de este rango es ruido del modelo. */
const ARO_MIN = 12;
const ARO_MAX = 24;

/**
 * COMPETIMOTOR: LO PEDIDO SIN STOCK SE MARCA Y SE DICE SIN «NO HAY» (21-nov-2026).
 * Con `politica.nuncaDecirNoHay` el resultado de la búsqueda lleva PRIMERO la
 * marca `sin_stock_en_lo_pedido` (la huella corta a 500 caracteres: de ahí la
 * lee el aviso al asesor, `services/sinStockAlAsesor.ts`) y AL FINAL la regla
 * del negocio, que manda sobre los «díselo con todas las letras» de arriba.
 * Sin el campo (Depot) devuelve el texto tal cual. Ver `domain/sinNoHay.ts`.
 */
export function conSinNoHay(json: string, pedido: PedidoSinStock | null): string {
  if (!politica.nuncaDecirNoHay || !pedido) return json;
  try {
    const cuerpo = JSON.parse(json) as Record<string, unknown>;
    return JSON.stringify({ [CAMPO_SIN_STOCK]: pedido, ...cuerpo, regla_del_negocio: REGLA_SIN_NO_HAY_VENDEDOR });
  } catch {
    return json;
  }
}

/**
 * Competimotor: lo más cercano de SU medida (otro tipo con stock) y la orden de
 * mostrarlo ya, que reemplaza la `regla` del «díselo y pregunta». Depot: nada.
 */
function cercanasDeSuMedida(suMedida: string | null | undefined): Record<string, unknown> {
  if (!politica.nuncaDecirNoHay || !suMedida) return {};
  const cercanas = lasMasCercanasConStock(parseTireSize(suMedida), new Set());
  if (!cercanas.length) return {};
  return { opciones_cercanas: cercanas, regla: reglaDeLasMasCercanas(cercanas) };
}

/**
 * LO MÁS CERCANO QUE SÍ HAY, para mostrarlo en el mismo turno (Competimotor,
 * F-01): primero la misma medida con stock (otro tipo o marca), después sus
 * equivalentes reales (`equivalentesAMostrar`: mismo aro, diámetro ±3 %).
 */
function lasMasCercanasConStock(
  size: TireSize | null,
  excluir: ReadonlySet<string>,
): Array<{ code: string; marca: string; diseno: string; medida: string }> {
  if (!size) return [];
  const misma = conStock(searchBySize(size)).filter((p) => !excluir.has(p.code));
  if (misma.length) {
    return tresOpciones(misma).map((p) => ({ code: p.code, marca: p.brand, diseno: p.design, medida: p.sizeLabel ?? "" }));
  }
  return equivalentesAMostrar(searchAlternatives(size), formatTireSize(size), false)
    .filter((e) => !excluir.has(e.code));
}

/**
 * Lo que se puede vender HOY.
 *
 * El candado de fitment le promete al vendedor opciones ofrecibles, no un
 * inventario de recuerdos: mandarle a un cliente tres llantas en cero es peor
 * que decirle que no hay, porque pregunta por una y recién ahí se entera.
 * Va aparte de `tresOpciones` porque esa función la comparten búsquedas que SÍ
 * quieren mostrar lo agotado (`buscar_por_aro_y_tipo`).
 */
function conStock(items: readonly CatalogItem[]): CatalogItem[] {
  return items.filter((item) => item.stock > 0);
}

/**
 * Último recurso del candado de fitment: una muestra real del stock.
 *
 * Se barre aro por aro porque el catálogo no expone un "dame todo" y esto usa
 * el mismo camino que el resto de las búsquedas. Son opciones REALES y
 * disponibles, pero no una recomendación para ese vehículo — la `regla` de la
 * tool obliga a decirlo. Corre solo cuando no hubo ni medida investigada ni aro
 * del cliente, que es la única forma de que el bot no tenga nada que ofrecer.
 *
 * Filtra por stock aquí adentro para que el nombre sea cierto: si el catálogo
 * está en cero, esto devuelve vacío y el candado se calla en vez de mentir.
 */
function muestraDelStock(): CatalogItem[] {
  const todo: CatalogItem[] = [];
  for (let aro = ARO_MIN; aro <= ARO_MAX; aro++) {
    todo.push(...tresOpciones(conStock(opcionesEnAro(aro, null).enElAro)));
  }
  return tresOpciones(todo);
}

/**
 * Aros que hoy tienen algo vendible.
 *
 * Es lo concreto que se le puede dar a alguien que todavía no sabe su medida:
 * «¿qué aro usa?» en seco es una pregunta más, pero «¿qué aro usa? tenemos del
 * 13 al 20» ya es una oferta. Se calcula del stock real para no prometer un aro
 * que no existe.
 */
function arosConStock(): number[] {
  const aros: number[] = [];
  for (let aro = ARO_MIN; aro <= ARO_MAX; aro++) {
    if (conStock(opcionesEnAro(aro, null).enElAro).length) aros.push(aro);
  }
  return aros;
}

/** Une listas del catálogo sin repetir códigos (una misma llanta cae por varias medidas). */
function sinRepetir(...listas: CatalogItem[][]): CatalogItem[] {
  const porCodigo = new Map<string, CatalogItem>();
  for (const lista of listas) for (const item of lista) if (!porCodigo.has(item.code)) porCodigo.set(item.code, item);
  return [...porCodigo.values()];
}

/** De dónde salieron las opciones; cambia lo que el vendedor puede afirmar sobre ellas. */
type OrigenOpciones = "medida_investigada" | "aro_del_cliente" | "medida_cercana" | "muestra_del_stock";

/**
 * CANDADO de `fitment_vehiculo`: convierte la investigación en algo vendible.
 *
 * El problema que resuelve no es de búsqueda sino de final de turno: hasta el
 * 7-ago, cuando la investigación no daba medida, la tool respondía una
 * limitación y una pregunta, y ahí se acababa la conversación. El cliente había
 * dicho su carro y su aro y aun así no vio ni una llanta.
 *
 * La regla es que si el catálogo tiene stock, de aquí sale al menos una opción,
 * degradando por escalones y diciendo siempre de qué escalón vino:
 *   a) las medidas que la investigación propuso, cruzadas contra el catálogo;
 *   b) el aro que dijo el cliente — dato suyo, no inferido;
 *   c) las medidas más cercanas que SÍ existen (mismo aro, ancho ±10mm);
 *   d) una muestra del stock, que ya no es una recomendación para ese vehículo.
 *
 * LOS CUATRO escalones exigen STOCK, no solo existencia. Que solo lo exigiera
 * el (a) fue el bug del 7-ago: una medida agotada se reportaba en
 * `medidas_agotadas` y volvía a salir como opción #1 por la puerta del aro, y
 * con el catálogo entero en cero el candado devolvía tres llantas invendibles
 * declarándolas «muestra del stock». La invariante correcta es: hay stock ⇒ hay
 * al menos una opción; no hay stock ⇒ `[]` y `origen: null`. El candado promete
 * no callarse teniendo qué vender, no promete tener qué vender.
 */
async function opcionesDeFitment(
  resultado: Pick<FitmentResearchResult, "sizes" | "candidatos">,
  aro: number | null,
  uso: UsoDeclarado | null = null,
): Promise<{
  opciones: CatalogItem[];
  /** El menú se salió del uso declarado para completarse (ver `escaleraPorUso`). */
  avisoTipo: string | null;
  origen: OrigenOpciones | null;
  medidasConStock: string[];
  medidasAgotadas: string[];
  /** Medidas que la investigación trajo con confianza baja: no se ofrecen. */
  medidasDescartadas: string[];
}> {
  await ensureCatalogReady();
  // Los proveedores reales llenan `candidatos`; si solo hay `sizes` (fixtures
  // viejos) se toman como confianza media para no perderlas.
  const candidatos: CandidatoFitment[] = resultado.candidatos.length
    ? resultado.candidatos
    : resultado.sizes.map((medida) => ({ medida, confianza: "media" as const, porque: "" }));
  // SOLO LO QUE SE PUEDE DECIR CON CONFIANZA (Manuel, 1-sep-2026): una medida
  // «baja» —inferida por analogía— no se convierte en llantas en la pantalla
  // del cliente. Se reporta aparte para que el vendedor sepa que existe.
  const medidasDescartadas = candidatos.filter((c) => c.confianza === "baja").map((c) => c.medida);
  const parseadas = candidatos
    .filter((c) => c.confianza !== "baja")
    .map((c) => ({ etiqueta: c.medida, size: parseTireSize(c.medida) }))
    .filter((m): m is { etiqueta: string; size: TireSize } => m.size !== null)
    // EL ARO DEL CLIENTE LE GANA A LA FICHA (conv 23160): con aro dicho, una
    // medida investigada de otro aro no es suya y no se ofrece.
    .filter((m) => !aro || m.size.rim === aro);

  const listasDisponibles: CatalogItem[][] = [];
  const medidasConStock: string[] = [];
  const medidasAgotadas: string[] = [];
  for (const { etiqueta, size } of parseadas) {
    const hits = searchBySize(size);
    if (!hits.length) continue;
    const disponibles = conStock(hits);
    if (disponibles.length) {
      listasDisponibles.push(disponibles);
      medidasConStock.push(etiqueta);
    } else {
      medidasAgotadas.push(etiqueta);
    }
  }

  const porMedida = escaleraPorUso(sinRepetir(...listasDisponibles), uso);
  if (porMedida.opciones.length) return { opciones: porMedida.opciones, avisoTipo: porMedida.avisoTipo, origen: "medida_investigada", medidasConStock, medidasAgotadas, medidasDescartadas };

  if (aro) {
    // Se filtra por stock ANTES de elegir las tres: `opcionesEnAro` comparte
    // `tresOpciones` con `buscar_por_aro_y_tipo`, que sí muestra agotadas. Si se
    // filtrara después, un escalón de marca cuya única llanta está en cero
    // dejaría fuera a la disponible de ese mismo escalón.
    const delAro = escaleraPorUso(conStock(opcionesEnAro(aro, null).enElAro), uso);
    if (delAro.opciones.length) return { opciones: delAro.opciones, avisoTipo: delAro.avisoTipo, origen: "aro_del_cliente", medidasConStock, medidasAgotadas, medidasDescartadas };
  }

  // Equivalentes de verdad: mismo aro Y diámetro dentro del ±3 %. Antes bastaba
  // el mismo aro con ±10 mm de ancho, y así salía una 255/50 «por» una 235/45.
  const cercanas = escaleraPorUso(conStock(sinRepetir(
    // El juez es uno solo (`domain/equivalencia.ts`): había una copia privada
    // del ±3 % acá, sin el aro ni el ancho que monta en el mismo rin.
    ...parseadas.map(({ etiqueta, size }) => searchAlternatives(size).filter((item) => esEquivalente(etiqueta, item.sizeLabel))),
  )), uso);
  if (cercanas.opciones.length) return { opciones: cercanas.opciones, avisoTipo: cercanas.avisoTipo, origen: "medida_cercana", medidasConStock, medidasAgotadas, medidasDescartadas };

  // Ya no hay «muestra del stock» por esta puerta: una llanta que no tiene
  // nada que ver con el carro no es una opción, es ruido con precio. Sin
  // medida confiable ni aro, lo que toca es pedir la medida (o la foto).
  return { opciones: [], avisoTipo: null, origen: null, medidasConStock, medidasAgotadas, medidasDescartadas };
}

/** Qué puede afirmar el vendedor sobre unas opciones, según de dónde salieron. */
const REGLA_POR_ORIGEN: Record<OrigenOpciones, string> = {
  medida_investigada:
    "Estas opciones SON de la medida que más usa ese vehículo. Mándalas ya con preparar_opciones (una premium, una de equilibrio, una económica). La medida la dedujiste tú, no la dio el cliente: PROHIBIDO generar_cotizacion en este turno; el cierre pide la medida escrita del filo de la llanta o una foto del costado, y con ella cotizas.",
  aro_del_cliente:
    "La investigación no dio una medida con stock, pero el cliente dijo su ARO y estas opciones son de ese aro. Ofrécelas como lo que son —opciones de su aro— y pídele la medida completa. No afirmes que son las de fábrica de su vehículo y NO cotices hasta tenerla.",
  medida_cercana:
    "No hay stock de las medidas investigadas. Estas son equivalentes de verdad (mismo aro, diámetro dentro del 3 %). Dilo tal cual: son equivalentes, no las de fábrica, y pide la medida escrita o la foto antes de cotizar.",
  muestra_del_stock:
    "Esto es una MUESTRA del stock, no una recomendación para ese vehículo. Mándala solo para que vea marcas y precios, y en la misma respuesta pide la medida o la foto del costado.",
};

function dateLabel(): string {
  return new Date().toLocaleDateString("es-EC", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Guayaquil",
  });
}

/**
 * La marca comercial con la que se le habla a ESTA conversación (R-45): la
 * identidad del local elegido (`conversations.nearest_store`) o, sin local, la
 * de la presentación. Depot tiene una sola, así que sus piezas no cambian.
 */
async function identidadDelChat(conversationId: number): Promise<string | undefined> {
  const [fila] = await sql<{ nearest_store: string | null }[]>`
    select nearest_store from conversations where id=${conversationId}
  `;
  // Sin local y con presentación combinada: undefined = todas las marcas.
  return identidadDeLaPieza(negocio, fila?.nearest_store ?? null);
}

/**
 * De la referencia que el agente conserva a la llanta concreta que se cotiza.
 *
 * Devuelve la lista, no un producto, porque los tres desenlaces piden respuestas
 * distintas y antes se trataban igual —como «no existe»—:
 *
 *  · **Una** — es esa; se cotiza.
 *  · **Varias** — el cliente pidió un modelo que Depot tiene en varias
 *    versiones. Eso es una PREGUNTA («¿la M/T o la A/T3W?»), no una negativa.
 *  · **Ninguna** — ahí sí no existe.
 *
 * El desempate fuerte es la medida que la conversación ya confirmó: sin ella,
 * «Falken Wildpeak M/T» son las ocho medidas que Depot surte de ese modelo y
 * nunca resolvía. Con ella, es una.
 */
/**
 * Las llantas de la última pieza que el cliente tiene EN PANTALLA (opciones o
 * comparativa). Es lo único que él pudo haber señalado al decir «la Falken».
 */
async function productosPresentados(conversationId: number): Promise<CatalogItem[]> {
  const [artifact] = await sql<{ products: Array<{ code?: string; brand?: string; design?: string }> }[]>`
    select products from quote_artifacts
    where conversation_id=${conversationId}
      and cycle=(select current_cycle from conversations where id=${conversationId})
      and kind in ('options','comparison')
    order by created_at desc, id desc limit 1
  `;
  return (Array.isArray(artifact?.products) ? artifact.products : [])
    .map((item) => findByCode(String(item.code ?? "")))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

async function resolvePresentedProduct(conversationId: number, reference: string): Promise<CatalogItem[]> {
  const products = await productosPresentados(conversationId);
  const clean = reference.trim().toLowerCase().replace(/[$,]/g, "");
  const numeric = Number(clean);
  const matches = products.filter((product) => {
    const labels = [product.code, product.id, product.design, `${product.brand} ${product.design}`]
      .map((value) => value.trim().toLowerCase());
    if (labels.includes(clean)) return true;
    return Number.isFinite(numeric) && (
      Math.round(product.minimumPriceWithTax) === Math.round(numeric) ||
      Math.abs(product.minimumPriceWithTax - numeric) < 0.01
    );
  });
  // Lo que ya se le mostró al cliente manda: si la referencia señala una de las
  // opciones de la pieza que tiene en pantalla, es esa y no hay nada que buscar.
  if (matches.length === 1) return matches;

  const [facts] = await sql<{ tire_size: string | null }[]>`
    select tire_size from conversations where id=${conversationId}
  `;
  return catalogCandidates(reference, facts?.tire_size ?? null);
}

/** «FALKEN WILDPEAK M/T (265/70R17) — código LT2657017WPMT» */
function etiquetaOpcion(item: CatalogItem): string {
  const medida = item.sizeLabel ? ` (${item.sizeLabel})` : "";
  return `${item.brand} ${item.design}${medida} — código ${item.code}`;
}

/**
 * Envía una pieza visual (cotización o comparativa) por WhatsApp.
 * Nunca lanza: si el render o el envío fallan, devuelve ok=false y el flujo
 * cae al PDF — el cliente jamás se queda sin su cotización (fallo del demo 20-jul).
 *
 * Devuelve `error` con la etapa y el motivo exacto. Antes solo iba a
 * console.error, así que una imagen que no salía era indistinguible de una que
 * sí: el cliente recibía el texto y en el panel no quedaba rastro.
 */
/**
 * ¿Alcanza con la foto, o el texto tiene que traer la cotización entera?
 *
 * Solo la foto cuando la pieza salió Y el dueño eligió «imagen_primero» en
 * Ajustes. El texto completo queda para los dos casos en que hace falta de
 * verdad: cuando el dueño pidió expresamente «texto_completo», y siempre que la
 * pieza NO haya salido — ahí el texto es lo único que le queda al cliente. Si no
 * se puede leer la configuración, se asume texto completo: de más información
 * nadie se queda sin cotización.
 */
async function soloLaFoto(imagenEnviada: boolean): Promise<boolean> {
  if (!imagenEnviada) return false;
  try {
    return (await getAiConfig()).formato === "imagen_primero";
  } catch {
    return false;
  }
}

async function sendVisual(
  conversationId: number,
  to: string,
  render: () => Promise<Buffer>,
  caption: string,
  filename: string,
  what: string,
): Promise<{ ok: boolean; providerId?: string; png?: Buffer; error?: string }> {
  let png: Buffer | undefined;
  let etapa: "render" | "envío" = "render";
  try {
    png = await render();
    etapa = "envío";
    const providerId = await sendImage(conversationId, to, png, caption, filename);
    // Lo que el cliente recibió queda guardado para el panel (services/piezasDelChat.ts):
    // redibujarla después usa el catálogo de ese momento y puede mostrar otra cosa.
    // guardarMedio no lanza nunca, y se hace sin esperar para no demorar el turno.
    if (providerId) {
      const enviada = png;
      void (async () => {
        const { piezaParaGuardar } = await import("../services/piezasDelChat.js");
        const { guardarMedio } = await import("../services/mediosDelChat.js");
        await guardarMedio({ waMessageId: providerId, conversationId, kind: "image", mime: "image/png", filename, bytes: piezaParaGuardar(enviada) });
      })().catch(() => undefined);
    }
    return { ok: true, providerId, png };
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    console.error(`❌ Imagen de ${what} falló en ${etapa}:`, err);
    return { ok: false, png, error: `${etapa}: ${motivo}` };
  }
}

/**
 * EL AVISO DE LLANTA DE PEDIDO SALE DE LA COTIZACIÓN MISMA (7-dic-2026).
 *
 * El aviso «Cotizó una llanta de la lista de pedido» lo armaba la salida del
 * turno leyendo la huella del agente. Pero tres caminos cotizan SIN el agente
 * (`cotizarLoElegido`, `recotizar`, `recomendarConLaPieza`): el «sí, cotíceme
 * las 4» a la única opción salía por uno de ellos y el asesor nunca se
 * enteraba de que había que conseguir la llanta (simulador, LK2 r1). Ahora la
 * herramienta avisa al cotizar, por cualquier camino. Si la salida del turno
 * también avisa, la llave del aviso es la misma y la base lo deja pasar una vez.
 */
function conAvisoDeLlantaDePedido(tool: AgentTool, ctx: AgentContext): AgentTool {
  if (!politica.listaDePedido) return tool;
  return {
    ...tool,
    execute: async (args) => {
      const resultado = await tool.execute(args);
      if (/"enviada"\s*:\s*true/.test(resultado)) {
        const { avisarLlantaDePedido } = await import("../services/llantaDePedidoAlAsesor.js");
        await avisarLlantaDePedido({
          conversation: ctx.conversation,
          huella: [{ herramienta: "generar_cotizacion", argumentos: JSON.stringify(args ?? {}), resultado }],
          textoDelCliente: ctx.currentUserText,
        }).catch((e: unknown) => {
          console.error(`⚠️ Conv ${ctx.conversation.id}: no salió el aviso de llanta de pedido al cotizar:`, e instanceof Error ? e.message : e);
        });
      }
      return resultado;
    },
  };
}

export function buildTools(ctx: AgentContext) {
  /**
   * El uso que el cliente declaró en esta visita (`domain/usoYTipo.ts`): sus
   * propias palabras, lo más reciente primero, y el argumento del modelo solo
   * como respaldo. Es la fuente única para las herramientas que arman un menú.
   */
  const usoDeLaVisita = async (usoDelModelo?: string | null): Promise<UsoDeclarado | null> => {
    const dichos = await sql<{ content: string; created_at: Date }[]>`
      select content, created_at from messages
      where conversation_id=${ctx.conversation.id}
        and cycle=${ctx.conversation.current_cycle}
        and direction='inbound' ${soloLoDelTurno()}
      order by created_at desc limit 12
    `;
    return usoDeLosTextos([ctx.currentUserText, ...mensajesDeLaVisitaActual(dichos).map((m) => m.content)])
      ?? (usoDelModelo ? usoDeclarado(usoDelModelo) : null);
  };
  /**
   * Las láminas de opciones de UNA medida en este ciclo: todo lo que el cliente
   * ya vio de ella (para «qué más tiene» y su tope) y la última, que es la que
   * tiene en pantalla.
   */
  const laminasDeLaMedida = async (medida: string) => {
    const piezas = await sql<{ metadata: Record<string, unknown> | null }[]>`
      select metadata from messages
      where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
        and metadata->>'piece'='options'
      order by created_at asc
    `;
    const deLaMedida = piezas
      .map((p) => p.metadata)
      .filter((m): m is Record<string, unknown> => Boolean(m) && m!.sizeLabel === medida && Array.isArray(m!.codes));
    const codigos = (m: Record<string, unknown>) => (m.codes as unknown[]).map(String);
    const ultima = deLaMedida.at(-1);
    return { vistos: new Set(deLaMedida.flatMap(codigos)), enPantalla: ultima ? codigos(ultima) : [] };
  };
  /**
   * LA SELECCIÓN POR MARCA (Competimotor, `politica.recomendacionPorMarca`), o
   * null si el cliente no la tiene (Depot). `vendibles` = las de UNA medida con
   * stock para la cantidad pedida, ya filtradas por tipo o uso. La usan
   * `buscar_llanta` (para entregarle al modelo las opciones elegidas) y
   * `preparar_opciones` (que las recalcula: el modelo no cambia el conjunto).
   *
   * Si el cliente ya tiene en pantalla una lámina de esa medida y no pidió más
   * ni otra marca, se conserva ESA (puede ser la de «qué más tiene»): contestar
   * «la más barata» no le vuelve a mandar la primera.
   */
  const seleccionPorMarca = async (
    vendibles: readonly CatalogItem[],
    medida: string,
  ): Promise<{ modo: ModoDeRecomendacion | "en_pantalla"; opciones: CatalogItem[]; vistos: Set<string>; marca?: string } | null> => {
    const regla = politica.recomendacionPorMarca;
    if (!regla || !vendibles.length) return null;
    const { vistos, enPantalla } = await laminasDeLaMedida(medida);
    // Lo que rechazó en esta visita no vuelve, salvo que lo pida por su nombre
    // (simulador Competimotor 18-nov, CM27). Ver `marcasRechazadas`.
    const entrantesDeLaVisita = await sql<{ content: string | null }[]>`
      select content from messages
      where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
        and direction='inbound'
      order by created_at desc limit 20
    `;
    const rechazadas = marcasRechazadas(
      [ctx.currentUserText, ...entrantesDeLaVisita.map((m) => m.content)], vendibles,
    );
    const pidioPorNombre = marcaNombradaEnLaMedida(ctx.currentUserText, vendibles);
    // «En marca kapsen tiene» y la medida en el mensaje siguiente: una marca que
    // SOLO está en la lista de pedido entró porque la nombró, así que es la que se
    // muestra, mientras no haya visto otra lámina de esa medida (22-dic-2026).
    const soloEnLaLista = vendibles.filter((p) => p.deLaListaDePedido
      && !rechazadas.has(p.brand.trim().toUpperCase())
      && !vendibles.some((q) => !q.deLaListaDePedido && esLaMismaMarca(q.brand, p.brand)));
    const textoDeLaMarca = pidioPorNombre || vistos.size
      ? ctx.currentUserText
      : entrantesDeLaVisita.find((m) => soloEnLaLista.some((p) => clienteNombro([m.content], p.brand)))?.content ?? ctx.currentUserText;
    const sinRechazadas = rechazadas.size
      ? vendibles.filter((p) => !rechazadas.has(p.brand.trim().toUpperCase()) || p.brand.trim().toUpperCase() === pidioPorNombre)
      : vendibles;
    const aMostrar = sinRechazadas.length ? sinRechazadas : vendibles;
    const r = recomendacionDeLaMedida(aMostrar, regla, { texto: textoDeLaMarca, yaMostrados: vistos });
    if (r.modo === "primera" && enPantalla.length) {
      const siguen = enPantalla.map((c) => vendibles.find((p) => p.code === c)).filter((p): p is CatalogItem => Boolean(p));
      if (siguen.length === enPantalla.length) return { modo: "en_pantalla", opciones: siguen, vistos };
    }
    return { ...r, vistos };
  };
  /** Con uso declarado, solo los tipos que le sirven (si hay alguno); si no, todos. */
  const delUsoSiHay = (productos: readonly CatalogItem[], uso: UsoDeclarado | null): CatalogItem[] => {
    if (!uso) return [...productos];
    const { compatibles } = separarPorUso(productos, uso, (p) => normalizarTipo(tipoDeProducto(p.code, p.design, p.name) ?? ""));
    return compatibles.length ? compatibles : [...productos];
  };
  /** Lo que se le dice al modelo cuando la lámina ya la eligió el código. */
  const reglaDeLaSeleccion = (sel: { modo: string; opciones: readonly CatalogItem[]; vistos: Set<string> }, medida: string): string => {
    const regla = politica.recomendacionPorMarca!;
    if (!sel.opciones.length) {
      return `El cliente ya vio TODAS las opciones de ${medida} que alcanzan para su compra (${sel.vistos.size}). NO llames preparar_opciones: díselo en una línea y ofrécele cotizar alguna de las que ya vio o que el asesor le consiga otra marca. PROHIBIDO inventar otras.`;
    }
    return `LA LÁMINA YA ESTÁ ELEGIDA por el sistema: llama preparar_opciones con TODOS estos códigos (${sel.opciones.map((p) => p.code).join(", ")}), sin quitar ni agregar. `
      + `Primero van ${regla.marcasPrimero.join(", ")} y la de mayor inventario entre las demás marcas, hasta ${regla.porLamina} por lámina; si el cliente pide más opciones, otra marca o algo más barato, vuelve a llamar buscar_llanta y preparar_opciones y salen las que todavía no vio (hasta ${regla.topeConMasOpciones} en total). `
      + "Si pide una marca concreta, búscala: esa marca manda. PROHIBIDO escribir estas opciones como lista en el chat: la herramienta manda la imagen y la lista con precios.";
  };
  /** Una medida en pulgadas o de carga se busca por su etiqueta exacta: no tiene ancho/perfil en mm. */
  const buscarEtiqueta = async (etiqueta: string, aro: number): Promise<string> => {
    const visita = await sql<{ content: string; created_at: Date }[]>`
      select content, created_at from messages
      where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
        and direction='inbound' ${soloLoDelTurno()}
      order by created_at desc limit 12
    `;
    const dicho = [ctx.currentUserText, ...mensajesDeLaVisitaActual(visita).map((m) => m.content)];
    const encontradas = searchByLabel(etiqueta, { tipo: tipoSolicitadoEn(dicho), dicho });
    await updateConversationFacts(ctx.conversation.id, { tireSize: etiqueta });
    const conStockFlotacion = encontradas.some((i) => i.stock > 0);
    // La marca que nombró, si está en su medida, es la que se muestra.
    const porMarca = await seleccionPorMarca(opcionesQueAlcanzan(conStock(encontradas), await cantidadDeLaFicha(ctx)), etiqueta);
    const elegidas = porMarca?.modo === "marca" ? porMarca.opciones : tresOpciones(encontradas);
    return conSinNoHay(JSON.stringify({
      medida: etiqueta,
      resultados: elegidas.map(toolItemDe(await cantidadDeLaFicha(ctx))),
      total_en_esa_medida: encontradas.length,
      regla: encontradas.some((i) => i.stock > 0)
        ? "PROHIBIDO listarlas en texto: llama preparar_opciones para que salga la imagen."
        : "Ninguna tiene stock. Dilo claro y ofrece consultar con el asesor; no inventes que llegará.",
    }), conStockFlotacion ? null : { medida: etiqueta, tipo: null, marca: null, aro });
  };
  const buscarLlanta = defineTool({
    name: "buscar_llanta",
    description:
      "Busca llantas en el catálogo real por medida exacta. Devuelve opciones con marca, precio final para el cliente (IVA incluido) y disponibilidad. Si no hay stock exacto, incluye alternativas del mismo aro que podrían servir al vehículo. Úsala SIEMPRE antes de mencionar precios o disponibilidad. Si el cliente dio una medida de flotación en pulgadas (30x9.5R15, 31x10.5R15, 33x12.50R15) manda SOLO `flotacion` con el texto tal cual lo escribió.",
    schema: z.object({
      flotacion: z
        .string()
        .nullable()
        .default(null)
        .describe("Medida de flotación tal como la escribió el cliente, ej. '30x9.5r15'. Null si dio una medida métrica."),
      width: z.number().int().describe("Ancho en mm, ej. 185"),
      aspect: z
        .number()
        .int()
        .nullable()
        .describe("Perfil, ej. 65. Null si el cliente dio una medida sin perfil como 185R14"),
      rim: z.number().describe("Aro en pulgadas, ej. 14. Los de camión van con su medio tal cual: 17.5, 19.5, 22.5"),
    }),
    run: async ({ width, aspect, rim: aroDelModelo, flotacion }) => {
      await ensureCatalogReady();
      let rim = aroDelModelo;
      if ([17, 19, 22, 24].includes(rim)) {
        const [f] = await sql<{ tire_size: string | null }[]>`
          select tire_size from conversations where id=${ctx.conversation.id}
        `;
        rim = aroConSuMedio({ width, aspect, rim }, [ctx.currentUserText, f?.tire_size]);
      }

      // Medidas en pulgadas (30x9.5R15). El catálogo las trae escritas de dos
      // formas — "30X9.5R15LT" y "30X9.50R15LT" — así que se busca por la forma
      // canónica: si no, la mitad del stock queda invisible.
      // La escritura del CLIENTE manda sobre los argumentos reconstruidos por
      // el modelo. Con «rin 15 la 31x10x50», el parser del inbound ya guardó
      // 31X10.5R15, pero el modelo llamó la tool como métrica 0R15 y la
      // sobrescribió. La fuente determinística evita esa degradación.
      const buscarFlotacion = (medida: FlotationSize) => buscarEtiqueta(formatFlotationSize(medida), medida.rim);
      const flotacionDelCliente = extractFlotationSizes(ctx.currentUserText ?? "")[0];
      if (flotacionDelCliente || flotacion) {
        const medida = flotacionDelCliente ?? extractFlotationSizes(flotacion ?? "")[0];
        if (medida) return buscarFlotacion(medida);
      }
      // «Tiene la llanta 5,50r13» (Mundillantas 1245): el modelo la pasó como
      // 140R13 y salieron llantas de auto. Lo que escribió el cliente manda.
      const convencionalDelCliente = extractTireSizes(ctx.currentUserText ?? "").length
        ? undefined
        : extractConventionalSizes(ctx.currentUserText ?? "")[0];
      if (convencionalDelCliente) return buscarEtiqueta(formatConventionalSize(convencionalDelCliente), convencionalDelCliente.rim);

      // UNA MEDIDA QUE NO ES MEDIDA NO SE BUSCA NI SE GUARDA (familia 1-A, 28-sep).
      // Conv 23250 y 22421: el cliente había escrito una flotación, el modelo
      // llamó esta herramienta como métrica con ancho 0 y aro 15, la búsqueda
      // salió vacía («no me aparece stock») y la ficha quedó en «0R15». Si los
      // argumentos no arman una medida legible, manda la ficha: si allí hay
      // una flotación, esa es la que se busca; si no, se le devuelve el error
      // al modelo en vez de inventar un «no hay».
      const medidaBuscada = formatTireSize({ width, aspect, rim });
      if (!medidaGuardable(medidaBuscada)) {
        const [ficha] = await sql<{ tire_size: string | null }[]>`
          select tire_size from conversations where id=${ctx.conversation.id}
        `;
        const flotacionDeLaFicha = extractFlotationSizes(ficha?.tire_size ?? "")[0];
        if (flotacionDeLaFicha) return buscarFlotacion(flotacionDeLaFicha);
        // «5.50R13», «7.00R16»: convencional de carga, tampoco es métrica
        // (Competimotor 5308 y Mundillantas 1245, dic-2026).
        const convencional = extractConventionalSizes(ficha?.tire_size ?? "")[0];
        if (convencional) return buscarEtiqueta(formatConventionalSize(convencional), convencional.rim);
        return JSON.stringify({
          error: "medida_invalida",
          regla: `${medidaBuscada} no es una medida: el ancho ${width} no existe. Si el cliente dio una medida en pulgadas (31x10.50R15, 33x12.50R15), vuelve a llamar con \`flotacion\` y el texto tal cual lo escribió. Si no dio medida, pídela; PROHIBIDO decir que no hay stock.`,
        });
      }

      const ajena = errorDeMedidaAjena(ctx, medidaBuscada);
      if (ajena) return ajena;
      // UNA MEDIDA QUE EL CLIENTE NO DIO NO SE BUSCA (12-sep, conv 3, 17:32).
      // Tras «rin 14», a «Que opciones tiene y precio del juego» el modelo buscó
      // 185/60R14 y la lámina salió en esa medida. Ver `medidaNoDada`.
      const entrantesDelCiclo = await sql<{ content: string }[]>`
        select content from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 12
      `;
      const [fichaDeMedida] = await sql<{ tire_size: string | null }[]>`
        select tire_size from conversations where id=${ctx.conversation.id}
      `;
      const aroSolo = medidaNoDada({
        medida: medidaBuscada,
        textos: [ctx.currentUserText, ...entrantesDelCiclo.map((m) => m.content)],
        medidaDeLaFicha: fichaDeMedida?.tire_size,
        huboFitment: (ctx.toolTrace ?? []).some((t) => t.herramienta === "fitment_vehiculo"),
      });
      if (aroSolo) {
        return JSON.stringify({
          error: "medida_no_dada",
          aro_del_cliente: aroSolo,
          regla: `El cliente NO escribió la medida ${medidaBuscada}: solo dio el aro ${aroSolo}. PROHIBIDO buscar o mostrar una medida que no dio. Si ya tiene la lámina de su aro, contesta en texto sobre esa; si no, usa buscar_por_aro_y_tipo con aro ${aroSolo}.`,
        });
      }

      const size = { width, aspect, rim };
      const exact = searchBySize(size, { dicho: [ctx.currentUserText, ...entrantesDelCiclo.map((m) => m.content)] });
      // «ME GUSTARÍA UN POCO MÁS ANCHA» (conv 22975, 24-sep): la dirección que
      // pidió el cliente filtra las alternativas —y las pide aunque su medida
      // tenga stock, porque justamente quiere otra—. Antes volvía la 215/65R16,
      // la misma sección que su 215/60R16. Ver `domain/equivalencia.ts`.
      const direccion = direccionPedida(ctx.currentUserText);
      // La que pidió antes en el ciclo también filtra (chat 22492): «más ancha»
      // dicho ayer no se olvida porque hoy escribió solo su medida.
      const direccionDelCiclo = direccion
        ?? direccionVigente([...entrantesDelCiclo].reverse().map((m) => m.content));
      const alternatives = exact.some((i) => i.stock > 0) && !direccion ? [] : searchAlternatives(size, direccionDelCiclo);
      // Aquí NO se consulta al Interbot a propósito. Se probó y se sacó el
      // 16-ago: `buscar_llanta` es la herramienta más frecuente del bot y le
      // añadía una ida y vuelta (hasta 20 s en el peor caso) a cada búsqueda,
      // para un beneficio marginal — el cliente ve los precios en la PIEZA, y
      // el playbook prohíbe listarlos en texto. La confirmación contra el
      // Interbot vive donde se enseña el número: `preparar_opciones` y
      // `generar_cotizacion`.
      await updateConversationFacts(ctx.conversation.id, { tireSize: formatTireSize(size) });
      // Nada se oculta aquí (`recorteConEscalera` garantiza cada tipo), pero se
      // marca cuál le sirve a su uso: el menú se arma solo con esos tipos.
      const usoDelCliente = await usoDeLaVisita();
      const sirvenAlUso = tiposCompatibles(usoDelCliente);
      // SIN STOCK EXACTO Y CON EQUIVALENTES DE VERDAD, SE MUESTRAN YA (V3a,
      // 28-sep: «¿Le muestro las opciones equivalentes?» retuvo una KR608
      // 245/70R16 que calzaba). El campo va PRIMERO: la huella del guardián
      // corta a 500 caracteres. Ver `domain/equivalentesPorMostrar.ts`.
      const textosDelCicloBuscar = [...entrantesDelCiclo].reverse().map((m) => m.content).concat(ctx.currentUserText ?? "");
      const aMostrar = equivalentesAMostrar(
        alternatives, formatTireSize(size), exact.some((i) => i.stock > 0),
        { direccion: direccionDelCiclo, carga: requisitoDeCarga(textosDelCicloBuscar) },
      );
      const tallaVecina = tallaDeAlLado(formatTireSize(size), aMostrar.map((e) => e.medida));
      const cambioDeLaVecina = tallaVecina ? queCambiaConLaEquivalente(formatTireSize(size), tallaVecina) : null;
      const cantidadFicha = await cantidadDeLaFicha(ctx);
      // COMPETIMOTOR: la lámina sale de la regla por marca (Falken, Winrun, Kenda
      // + la de mayor inventario), no de la escalera por precio. Solo con una
      // medida completa: sin perfil la búsqueda mezcla medidas.
      const porMarca = !aMostrar.length && size.aspect !== null
        ? await seleccionPorMarca(
            delUsoSiHay(opcionesQueAlcanzan(conStock(exact), cantidadFicha), usoDelCliente),
            formatTireSize(size),
          )
        : null;
      if (porMarca?.opciones.length) fijarEscalonesDelConjunto(porMarca.opciones);
      const sinStockExacto = !exact.some((i) => i.stock > 0);
      return conSinNoHay(JSON.stringify({
        ...(aMostrar.length ? { [CAMPO_EQUIVALENTES]: aMostrar } : {}),
        // La talla de al lado y qué cambia, ya calculado (checklist v3, R-25).
        ...(tallaVecina && cambioDeLaVecina ? { talla_de_al_lado: { medida: tallaVecina, que_cambia: cambioDeLaVecina } } : {}),
        // Va arriba: la huella del Guardián corta a 500 caracteres.
        ...(porMarca ? { seleccion_por_marca: porMarca.modo } : {}),
        medida: formatTireSize(size),
        ...(usoDelCliente
          ? {
              uso_declarado: usoDelCliente,
              tipos_que_le_sirven: sirvenAlUso,
              regla_de_uso: "El cliente ya dijo para qué la quiere: el menú (preparar_opciones) se arma SOLO con los tipos de 'tipos_que_le_sirven' (le_sirve_a_su_uso: true). PROHIBIDO ofrecer como costo, equilibrio o premium una de otro tipo (una M/T para ciudad, una H/T para lodo); si de sus tipos no hay dos con stock, dilo en una línea en vez de rellenar en silencio.",
            }
          : {}),
        resultados: (porMarca ? porMarca.opciones : recorteConEscalera(exact, 5)).map((p) => ({
          ...toolItem(p, cantidadFicha),
          ...(sirvenAlUso ? { le_sirve_a_su_uso: sirvenAlUso.includes(normalizarTipo(tipoDeProducto(p.code, p.design, p.name) ?? "")) } : {}),
        })),
        alternativas_mismo_aro: recorteConEscalera(alternatives, 3).map(toolItemDe(cantidadFicha)),
        ...(direccion
          ? {
              direccion_pedida: direccion,
              regla_de_direccion: alternatives.length
                ? `El cliente pidió una ${direccion.replace("mas_", "más ")} que su ${formatTireSize(size)}: 'alternativas_mismo_aro' ya son SOLO las que van para ese lado y le calzan (mismo aro, diámetro ±3 %). PROHIBIDO ofrecerle otra medida que no esté ahí.`
                : `El cliente pidió una ${direccion.replace("mas_", "más ")} que su ${formatTireSize(size)} y no hay ninguna que vaya para ese lado y le calce (mismo aro, diámetro ±3 %). Díselo así y ofrece que el asesor le confirme; PROHIBIDO ofrecerle otra medida como si fuera lo que pidió.`,
            }
          : {}),
        siguiente_paso: aMostrar.length
          ? reglaDeMostrarEquivalentes(formatTireSize(size))
            + (tallaVecina && cambioDeLaVecina
              ? ` Y dile en UNA frase qué cambia con la talla de al lado, con el dato de 'talla_de_al_lado' tal cual: «la ${tallaVecina} ${cambioDeLaVecina}». No inventes otra diferencia.`
              : "")
          : porMarca
          ? reglaDeLaSeleccion(porMarca, formatTireSize(size))
          : "PROHIBIDO escribir estas opciones como lista en el chat. Para mostrárselas al cliente llama preparar_opciones con máximo 3 códigos (una premium, una de equilibrio y una económica) — esa herramienta manda la imagen. Si escribes precios y disponibilidad en texto, el cliente recibe un muro y no ve la pieza. Y si el cliente pide un TIPO (A/T, H/T, R/T, M/T…) en cualquier turno, esta lista NO responde eso: busca de nuevo con buscar_por_aro_y_tipo pasándole el aro y ese tipo antes de afirmar o negar disponibilidad.",
      }), sinStockExacto ? { medida: formatTireSize(size), tipo: null, marca: null, aro: size.rim } : null);
    },
  });

  // Los ejemplos de búsqueda salen de la escalera del cliente: con Depot,
  // «'205/55R16 Falken' y 'KR203'»; sin escalera, ninguno (no se inventan marcas).
  const ejemplosDeBusqueda = () => {
    const { marcaPremium, lineaEconomica } = ejemplosDeLaEscalera();
    const ejemplos = [marcaPremium ? `'205/55R16 ${marcaPremium}'` : null, lineaEconomica ? `'${lineaEconomica}'` : null]
      .filter(Boolean);
    return ejemplos.length ? ` como ${ejemplos.join(" y ")}` : "";
  };
  /**
   * «Ni el modelo ni la medida están en el catálogo»: qué se puede afirmar
   * depende de la MARCA (lista única `domain/marcasDeLlanta.ts`). Una marca que
   * no se vende se dice claro; una que sí, no se niega por un modelo que no
   * aparece; y sin marca conocida el nombre puede ser un apodo del anuncio
   * («Klever»): no se afirma que no existe, se pide la medida.
   */
  const reglaSinModeloNiMedida = (consulta: string): string => {
    const n = ` ${normalizeCatalogText(consulta)} `;
    const marca = MARCAS_DE_LLANTA_CONOCIDAS.find((m) => n.includes(` ${m} `));
    const OFRECE = "ofrece buscar por su medida (la del costado), su vehículo o el aro para no dejarlo sin nada.";
    if (!marca) {
      return `Ese nombre no aparece en el catálogo y puede ser como lo llama el anuncio, no el modelo: NO digas que no existe; dilo así y ${OFRECE}`;
    }
    const laManejamos = searchByText(marca, 20).some((i) => normalizeCatalogText(i.brand) === marca);
    return laManejamos
      ? `La marca ${marca.toUpperCase()} SÍ la manejamos; lo que no aparece es ese modelo o esa medida: dilo así (PROHIBIDO «no tenemos ${marca.toUpperCase()}») y ${OFRECE}`
      : `${marca.toUpperCase()} no la manejamos: ahí sí dilo claro y ${OFRECE}`;
  };
  const buscarCatalogo = defineTool({
    name: "buscar_catalogo",
    description:
      `Busca el catálogo real por texto: medida completa, código, marca, diseño o combinaciones${ejemplosDeBusqueda()}. Devuelve máximo 8 opciones ordenadas por coincidencia y disponibilidad. Úsala cuando el cliente escriba una referencia o una consulta libre.`,
    schema: z.object({
      consulta: z.string().min(2).max(100),
    }),
    run: async ({ consulta }) => {
      await ensureCatalogReady();
      const MOSTRAR =
        "PROHIBIDO escribir estas opciones como lista en el chat. Para mostrárselas al cliente llama preparar_opciones con máximo 3 códigos (una premium, una de equilibrio y una económica) — esa herramienta manda la imagen. Si escribes precios y disponibilidad en texto, el cliente recibe un muro y no ve la pieza.";
      // Búsqueda en escalera: lo exacto y, si no hay, QUÉ SÍ HAY. El catálogo
      // nunca responde con un `[]` mudo — eso es lo que empujaba al modelo a
      // inventar un «no aparece en catálogo» (14-ago). Y no se escala al
      // asesor: con estos datos el bot arma solo una respuesta precisa.
      const escalera = searchWithLadder(consulta, 8);
      // «5.50/13 para carga» buscado por palabras traía una 255/60R18 (simulador,
      // 23-dic-2026). Si el cliente escribió una medida en pulgadas o de carga que
      // hay con stock y ningún resultado es de ella, se busca esa medida.
      const escrita = medidaCanonica(ctx.currentUserText ?? "");
      if (escrita && !parseTireSize(escrita) && [null, escrita].includes(medidaCanonica(consulta))
        && !escalera.resultados.some((r) => medidaCanonica(r.sizeLabel ?? "") === escrita)
        && conStock(searchByLabel(escrita, { tipo: tipoSolicitadoEn([ctx.currentUserText]), dicho: [ctx.currentUserText] })).length) {
        return buscarEtiqueta(escrita, Number(/R(\d+(?:\.5)?)/.exec(escrita)?.[1]));
      }
      if (!escalera.sinCoincidenciaExacta) {
        // «Wrangler KR601» / «Kenda Klever KR601»: el catálogo encontró el modelo
        // descartando una palabra que ningún producto tiene (Sprint 4). No es una
        // coincidencia exacta del nombre que escribió el cliente: el vendedor lo
        // tiene que decir («en catálogo figura como KR601»). El campo va primero:
        // la huella del Guardián corta a 500 caracteres.
        const ignoradas = escalera.palabrasIgnoradas ?? [];
        const primero = escalera.resultados[0];
        return JSON.stringify({
          ...(ignoradas.length
            ? {
                palabras_que_no_figuran: ignoradas,
                regla_de_nombre:
                  `«${ignoradas.join(" ")}» no figura en el catálogo: estos resultados salen del resto de la consulta. `
                  + `NO los presentes como el nombre exacto que escribió el cliente: dile que en catálogo figura como `
                  + `«${primero ? `${primero.brand} ${primero.design}` : "el modelo de los resultados"}» y confirma que es la que busca.`,
              }
            : {}),
          consulta,
          resultados: escalera.resultados.map(toolItemDe(await cantidadDeLaFicha(ctx))),
          siguiente_paso: MOSTRAR,
        });
      }

      const sizeLabel = escalera.medidaPedida;
      const enEsaMedida = escalera.enEsaMedida;
      const elModeloEnOtrasMedidas = escalera.modeloEnOtrasMedidas;
      const estado = catalogStatus();
      // Catálogo vacío o caído: aquí NO se puede afirmar que algo no existe.
      // Es un problema del sistema, no una respuesta comercial.
      const catalogoCaido = estado.items === 0 || Boolean(estado.error);

      return JSON.stringify({
        consulta,
        resultados: [],
        sin_coincidencia_exacta: true,
        medida_pedida: sizeLabel,
        en_esa_medida: enEsaMedida.map(toolItemDe(await cantidadDeLaFicha(ctx))),
        ese_modelo_en_otras_medidas: elModeloEnOtrasMedidas.map(toolItemDe(await cantidadDeLaFicha(ctx))),
        catalogo: { items: estado.items, error: estado.error },
        siguiente_paso: catalogoCaido
          ? "El catálogo no está disponible ahora mismo: NO afirmes que no tenemos nada. Dile que lo confirmas en un momento y avisa con notificar_vendedor."
          : [
              "NO digas «no tenemos» en seco: responde con lo que estos datos SÍ dicen, en una sola frase corta y honesta.",
              enEsaMedida.length
                ? `En ${sizeLabel} SÍ hay stock (mira 'en_esa_medida'): dile que ese modelo exacto no lo manejas en esa medida y muéstrale lo que sí hay con preparar_opciones.`
                : null,
              elModeloEnOtrasMedidas.length
                ? "Ese modelo SÍ existe en otras medidas (mira 'ese_modelo_en_otras_medidas'): dilo, nombrando las medidas, por si cambió de aro."
                : null,
              !enEsaMedida.length && !elModeloEnOtrasMedidas.length
                ? reglaSinModeloNiMedida(consulta)
                : null,
              MOSTRAR,
            ].filter(Boolean).join(" "),
      });
    },
  });

  const buscarPorAroYTipo = defineTool({
    name: "buscar_por_aro_y_tipo",
    description:
      "Busca por ARO y (opcional) TIPO de llanta: H/T, A/T, R/T, M/T, turismo, turismo SUV, turismo UHP, comercial. EL ARO SOLO YA ALCANZA: si el cliente dijo 'para rin 19' o 'aro 16' sin decir el tipo, llámala igual con tipo: null y te devuelve todas las medidas que existen en ese aro. Úsala también cuando pida 'una R17 A/T' o 'todo terreno para aro 16', o cuando cambió los aros y ya no sirve la medida original. Y OBLIGATORIA cuando el cliente ya tiene medida y DESPUÉS pide un tipo ('en A/T', 'pero M/T', 'la quiero todo terreno'): llámala con el aro de su medida y ese tipo — la medida confirmada filtra sola. PROHIBIDO afirmar o negar que hay un tipo usando resultados de una búsqueda anterior sin tipo: esa lista viene recortada y esconde opciones. El aro le gana al vehículo: si el cliente dio aro y carro en el mismo mensaje, usa esta y no fitment_vehiculo. Devuelve las medidas que existen en ese aro con su tipo y precio.",
    schema: z.object({
      aro: z.number().min(12).max(24.5).describe("Aro en pulgadas, ej. 17. Los de camión van con su medio: 17.5, 22.5"),
      tipo: z
        .string()
        .nullable()
        .default(null)
        .describe("Tipo pedido: A/T, H/T, R/T, M/T, turismo, turismo SUV, turismo UHP, comercial. Null si no lo dijo."),
      uso: z
        .string()
        .nullable()
        .default(null)
        .describe("Uso que declaró el cliente, si lo dijo (ciudad, mixto, trabajo pesado)."),
      ancho: z
        .number()
        .int()
        .nullable()
        .default(null)
        .describe("Ancho en mm si el cliente lo dio con el aro ('235 rin 15' → 235). Null si no."),
    }),
    run: async ({ aro, tipo, uso, ancho }) => {
      await ensureCatalogReady();
      // «235 RIN 15» (R-25): el ancho dicho con el aro filtra la búsqueda,
      // venga por el parámetro o leído del propio mensaje (la ruta directa
      // sin modelo llama sin ancho, y el cliente lo escribió igual).
      // «5.50/13 para carga» (Competimotor 5308) es una medida COMPLETA: leída como
      // «aro 13» salían llantas de auto. Si la hay, se busca esa.
      const deCargaEscrita = extractTireSizes(ctx.currentUserText ?? "").length
        ? undefined
        : extractConventionalSizes(ctx.currentUserText ?? "").find((m) => m.rim === aro);
      if (deCargaEscrita) {
        const etiqueta = formatConventionalSize(deCargaEscrita);
        const dicho = [ctx.currentUserText];
        if (conStock(searchByLabel(etiqueta, { tipo: tipoSolicitadoEn(dicho), dicho })).length) return buscarEtiqueta(etiqueta, aro);
      }
      const anchoDelTexto = anchoYAro(ctx.currentUserText ?? "");
      const anchoPedido = ancho ?? (anchoDelTexto?.aro === aro ? anchoDelTexto.ancho : null);
      // MEDIA MEDIDA EN PULGADAS NO SE CONTESTA CON MÉTRICAS (12-sep, conv 3,
      // 17:40). «¿Dispone llantas MT 30.5 r15?» terminó en «la opción que
      // tengo es KENDA KR29 en medida 235/75R15». Falta el ancho: se pregunta, y
      // se nombran las de pulgadas que sí hay en ese aro.
      const incompleta = flotacionIncompleta(ctx.currentUserText ?? "");
      if (incompleta && incompleta.rim === aro) {
        const enPulgadas = medidasEnPulgadasCercanas(searchByRim(aro), incompleta.diameter, 4);
        return JSON.stringify({
          encontrado: false,
          aro,
          medida_incompleta: `${incompleta.diameter} R${aro}`,
          falta: "ancho",
          medidas_en_pulgadas_con_stock: enPulgadas,
          regla: `El cliente escribió una medida en pulgadas incompleta (${incompleta.diameter} R${aro}): falta el ANCHO, la cifra del medio. `
            + "PROHIBIDO ofrecer o nombrar medidas métricas (del tipo 235/75R15) como si fueran la suya. "
            + `Pregúntale el ancho${enPulgadas.length ? ` y nómbrale las que sí hay: ${enPulgadas.join(", ")}` : ""}.`,
        });
      }
      // La medida que el cliente ya confirmó entra al filtro. Sin esto, «una
      // A/T» con 265/65R18 en la ficha devolvía A/T de cualquier medida del
      // aro 18 (25-ago): el aro llega por el parámetro, la medida se quedaba
      // en la conversación.
      const [ficha] = await sql<{ tire_size: string | null; vehicle: string | null }[]>`
        select tire_size, vehicle from conversations where id=${ctx.conversation.id}
      `;
      // ¿Habló de una camioneta, un SUV o un 4x4 —él o el anuncio por el que
      // llegó—? Entonces, sin tipo pedido, el aro NO se abre a llantas de auto.
      const anuncio = await anuncioDeLaConversacion(ctx.conversation.id).catch(() => null);
      const dichoEnLaVisita = await sql<{ content: string }[]>`
        select content from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 12
      `;
      const esDeCamioneta = !tipo && claseDeVehiculoEnTexto([
        ctx.currentUserText, ficha?.vehicle, anuncio?.titulo, anuncio?.texto, uso,
        ...dichoEnLaVisita.map((m) => m.content),
      ]) === "camioneta";
      // El USO que declaró el cliente decide qué TIPOS pueden ser el costo, el
      // equilibrio y el premium del menú (`domain/usoYTipo.ts`). Sus propias
      // palabras mandan (lo más reciente primero); el argumento del modelo es
      // el respaldo. Un tipo pedido explícito ignora el uso.
      const usoDelCliente = usoDeLosTextos([ctx.currentUserText, ...dichoEnLaVisita.map((m) => m.content)])
        ?? (uso ? usoDeclarado(uso) : null);
      // «Pantaneras» sin tipo escrito: el M/T del modelo no deja fuera a la R/T (469, Competimotor).
      const tipoQueFiltra = tipoQueFiltraLaBusqueda(
        tipo, usoDelCliente, [ctx.currentUserText ?? "", ...dichoEnLaVisita.map((m) => m.content)],
      );
      const {
        pedido, enElAro: enElAroTodas, delTipo: delTipoTodas, seleccion: seleccionTodas, avisoTipo, suMedida, sinTipoEnSuMedida, sinEquivalenteQueCalce,
      } = opcionesEnAro(aro, tipoQueFiltra, ficha?.tire_size, esDeCamioneta, usoDelCliente, anchoPedido,
        [ctx.currentUserText, ...dichoEnLaVisita.map((m) => m.content)]);
      // LLANTA DE CARGA (F-06, chat 1717: «195R15C» → 195/45R15 y 195/60R15 de
      // auto). Con C / LT / furgoneta / «para cargar» solo pasan las de carga del
      // aro; si no queda ninguna, se dice y va al asesor. Solo Competimotor.
      const pideCarga = politica.casosSueltosF06 === true
        && [ctx.currentUserText, ...dichoEnLaVisita.map((m) => m.content)].some((t) => pideLlantaDeCarga(t));
      const deCarga = <T extends { name: string }>(xs: T[]): T[] => (pideCarga ? xs.filter((x) => esLlantaDeCarga(x)) : xs);
      const enElAro = deCarga(enElAroTodas);
      const delTipo = deCarga(delTipoTodas);
      // La escalera eligió de pasajero: las de carga del aro pasan a ser la selección.
      const seleccion = !pideCarga || deCarga(seleccionTodas).length ? deCarga(seleccionTodas) : delTipo.slice(0, 3);
      const sinCargaQueSirva = pideCarga && !seleccion.length;
      // Del ancho pedido no hay NADA en el aro: se dice, con los anchos
      // cercanos que sí hay — nunca se sustituye el ancho en silencio (la
      // demo del 4-nov: «235 rin 15» salió como 205/65, 185/65 y 195/55).
      const sinNoHayAro = (json: string, medida: string | null) =>
        conSinNoHay(json, { medida, tipo: pedido || null, marca: null, aro });
      if (sinCargaQueSirva) {
        return sinNoHayAro(JSON.stringify({
          encontrado: false,
          aro,
          pide_llanta_de_carga: true,
          regla: `El cliente pidió llanta de CARGA (C / LT) en aro ${aro} y no hay ninguna de carga con stock que le sirva. PROHIBIDO ofrecerle llantas de pasajero (de auto) como reemplazo. Dígale que un asesor le revisa la de carga y llama notificar_vendedor (caso_sin_resolver).`,
        }), `${anchoPedido ?? ""} aro ${aro} de carga`.trim());
      }
      if (anchoPedido !== null && !enElAro.length) {
        const anchosDelAro = [...new Set(
          searchByRim(aro)
            .filter((item) => item.stock > 0 && item.size?.width)
            .map((item) => item.size!.width),
        )].sort((a, b) => Math.abs(a - anchoPedido) - Math.abs(b - anchoPedido)).slice(0, 4);
        return sinNoHayAro(JSON.stringify({
          encontrado: false,
          aro,
          ancho_pedido: anchoPedido,
          anchos_cercanos_con_stock: anchosDelAro,
          regla:
            `El cliente pidió ancho ${anchoPedido} en aro ${aro} y NO hay ninguna llanta de ese ancho. `
            + "Díselo con todas las letras y PROHIBIDO ofrecer otro ancho como si fuera el pedido. "
            + (anchosDelAro.length
              ? `Puedes nombrarle los anchos cercanos que sí hay en ese aro (${anchosDelAro.join(", ")}) y preguntarle si alguno le sirve — son OTRA medida, no la suya.`
              : "En ese aro no queda stock; ofrece tomar el pedido con el asesor."),
        }), `${anchoPedido} aro ${aro}`);
      }
      if (esDeCamioneta && !delTipo.length) {
        return JSON.stringify({
          encontrado: false,
          aro,
          regla: `El cliente busca llanta de camioneta / SUV / 4x4 y en aro ${aro} no aparece ninguna de ese tipo con este dato solo. `
            + "PROHIBIDO mostrarle llantas de auto. Pídele la medida del costado (o una foto) para buscarle la suya.",
        });
      }

      // El ancho que el cliente rechazó no vuelve a salir por esta puerta.
      // 31-ago (conv 3 c20, producción): «ya no 185, ¿qué otras tiene?» y esta
      // búsqueda devolvió dos 185 igual — el rechazo se filtraba en
      // `preparar_opciones` pero no aquí, y el modelo eligió los códigos de
      // esta lista. La restricción se lee de los mensajes de la visita, con el
      // mismo criterio que `preparar_opciones`.
      const inboundVisita = await sql<{ content: string; created_at: Date }[]>`
        select content, created_at from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 12
      `;
      const restricciones = restriccionesDeLlanta([
        ...mensajesDeLaVisitaActual(inboundVisita).map((m) => m.content).reverse(),
        ctx.currentUserText,
      ]);
      const delTipoPermitido = delTipo.filter(
        (p) => !violaRestriccionesDeLlanta(p.sizeLabel, restricciones),
      );
      // Hay stock en el aro pero TODO es del ancho rechazado: eso no es «no
      // encontrado» a secas — la respuesta honesta es que no hay otra medida.
      if (delTipo.length && !delTipoPermitido.length) {
        return JSON.stringify({
          encontrado: false,
          aro,
          tipo_pedido: pedido || null,
          anchos_rechazados: restricciones.anchosRechazados,
          medidas_que_hay_pero_rechazo: [...new Set(delTipo.map((p) => p.sizeLabel))],
          regla:
            `En el aro ${aro} TODO el stock es de anchos que el cliente YA rechazó (${restricciones.anchosRechazados.join(", ")}). `
            + "Díselo con todas las letras — «en ese aro solo manejo esa medida y usted me dijo que ya no la quiere» — y "
            + "PROHIBIDO volver a mandarle esas opciones o la pieza. Ofrece las dos salidas reales: que te diga marca, modelo y año "
            + "de su vehículo para confirmar qué medida alternativa sí le calza, o que un asesor se lo confirme en el local.",
        });
      }
      // La selección original (que prefiere su medida confirmada) se respeta
      // mientras sobreviva al filtro; si el rechazo la vació, se rearma la
      // escalera con lo que sí se puede ofrecer.
      const seleccionFiltrada = seleccion.filter(
        (p) => !violaRestriccionesDeLlanta(p.sizeLabel, restricciones),
      );
      let avisoDelMenu = avisoTipo;
      let seleccionPermitida = seleccionFiltrada;
      if (!seleccionFiltrada.length) {
        const rearmada = escaleraPorUso(
          conStock(delTipoPermitido).length ? conStock(delTipoPermitido) : delTipoPermitido,
          pedido ? null : usoDelCliente,
        );
        seleccionPermitida = rearmada.opciones;
        avisoDelMenu = rearmada.avisoTipo;
      }

      // HAY DE ESE TIPO EN EL ARO, PERO NINGUNA QUE LE CALCE.
      //
      // Conv 17831 (9-sep): pidió 285/75R16 A/T, en su medida no había, y el
      // aro 16 le devolvió 215/65R16, 245/70R16 y 235/70R16 — entre 10 y 18 %
      // menos de diámetro. Ofrecer eso como «equivalente de su aro» es vender
      // otra llanta con la palabra «equivalente» puesta encima. La respuesta
      // honesta es que en ese aro no hay ninguna que le monte.
      if (sinEquivalenteQueCalce) {
        return sinNoHayAro(JSON.stringify({
          encontrado: false,
          aro,
          tipo_pedido: pedido || null,
          su_medida: suMedida,
          medidas_del_tipo_que_no_le_calzan: [...new Set(delTipo.map((p) => p.sizeLabel))],
          regla:
            `De ${pedido ?? "ese tipo"} hay en el aro ${aro}, pero NINGUNA le calza a su ${suMedida}: `
            + "las que hay se salen del 3 % de diámetro exterior y montarlas le cambia el velocímetro y la caja. "
            + "PROHIBIDO ofrecerlas como «equivalentes» ni mandar la pieza con ellas. Dile la verdad —«de ese tipo "
            + "no tengo ninguna que le calce a su medida»— y ofrece las dos salidas reales: otro tipo en su medida "
            + "exacta, o que el asesor le confirme en el local si le entra alguna.",
          ...cercanasDeSuMedida(suMedida),
        }), suMedida);
      }

      if (!delTipo.length) {
        return sinNoHayAro(JSON.stringify({
          encontrado: false,
          aro,
          tipo_pedido: pedido || null,
          hay_en_el_aro: enElAro.length,
          tipos_disponibles_en_ese_aro: [
            ...new Set(enElAro.map((i) => tipoDeProducto(i.code, i.design, i.name)).filter(Boolean)),
          ],
          regla:
            "No hay stock de ese tipo en ese aro. Dile qué tipos SÍ hay en ese aro y pregunta el uso; no inventes que llegará ni ofrezcas otro tipo como si fuera el pedido.",
          ...cercanasDeSuMedida(suMedida),
        }), suMedida ?? null);
      }

      const info = pedido ? infoTipo(pedido) : null;
      // Sin nada en su medida, lo elegido del aro son sus equivalentes: se
      // muestran en este turno, igual que desde `buscar_llanta`.
      const aMostrarDelAro = sinTipoEnSuMedida && suMedida
        ? equivalentesAMostrar(seleccionPermitida, suMedida, false, (() => {
          const textosDelCiclo = [...inboundVisita].reverse().map((m) => m.content).concat(ctx.currentUserText ?? "");
          return { direccion: direccionVigente(textosDelCiclo), carga: requisitoDeCarga(textosDelCiclo) };
        })())
        : [];
      const respuestaDelAro = JSON.stringify({
        ...(aMostrarDelAro.length ? { [CAMPO_EQUIVALENTES]: aMostrarDelAro } : {}),
        encontrado: true,
        aro,
        tipo_pedido: pedido || null,
        que_es_ese_tipo: info
          ? { nombre: info.nombre, definicion: info.definicion, cuando_va: info.cuandoOfrecerla, cuando_no: info.noOfrecerlaSi }
          : null,
        uso_declarado: usoDelCliente ?? uso,
        // Los tipos que le sirven a ese uso, y —si el menú tuvo que salirse de
        // ellos— el aviso. El guardián lo lee de aquí: no se calla ni se cambia.
        tipos_que_le_sirven: tiposCompatibles(usoDelCliente) ?? undefined,
        ...(avisoDelMenu ? { aviso_tipo: avisoDelMenu } : {}),
        su_medida: suMedida,
        sin_tipo_en_su_medida: sinTipoEnSuMedida,
        // Tres y no seis: una por escalón de marca.
        opciones: seleccionPermitida.map(toolItemDe(await cantidadDeLaFicha(ctx))),
        otras_en_ese_aro: delTipoPermitido.length - seleccionPermitida.length,
        ...(restricciones.anchosRechazados.length
          ? { anchos_rechazados_excluidos: restricciones.anchosRechazados }
          : {}),
        regla: [
          "PROHIBIDO listarlas en texto. Llama preparar_opciones con estos códigos para que salga la imagen (una premium, una de equilibrio, una económica). Si el cliente no dijo el uso ni el tipo, se lo preguntas DESPUÉS de mandarle la imagen — nunca retengas las opciones para preguntar primero. No afirmes un tipo que no venga en 'tipo'.",
          avisoDelMenu
            ? `AVISO DE TIPO (obligatorio decirlo): ${avisoDelMenu}`
            : null,
          restricciones.anchosRechazados.length
            ? `Se EXCLUYERON los anchos ${restricciones.anchosRechazados.join(", ")} que el cliente rechazó: no los vuelvas a ofrecer ni a cotizar.`
            : null,
          // Estas opciones NO son de su medida y hay que decirlo. `preparar_opciones`
          // ya hornea el aviso de equivalentes en el mensaje que sale verbatim
          // (candado 3), así que aquí basta con que el modelo no las presente
          // como suyas mientras tanto.
          sinTipoEnSuMedida
            ? `En su medida ${suMedida} NO hay ${pedido ?? "de ese tipo"}: estas son de OTRAS medidas del aro ${aro}. Dilo con todas las letras —«en su ${suMedida} no me queda ${pedido ?? "de ese tipo"}, estas son equivalentes que sí le entran»— y nombra la medida de cada una. Nunca las llames «su medida».`
            : null,
        ].filter(Boolean).join(" "),
      });
      return sinTipoEnSuMedida && suMedida ? sinNoHayAro(respuestaDelAro, suMedida) : respuestaDelAro;
    },
  });

  // Las marcas con condiciones definidas en el conocimiento DEL CLIENTE
  // (`assets/<negocio>/conocimiento-marcas.json`): con Depot FALKEN, KENDA y
  // WINRUN — GITI queda fuera porque no tiene seguro ni rendimiento cargados.
  const enTitulo = (marca: string) => marca.charAt(0) + marca.slice(1).toLowerCase();
  const cuantasEnLetras = (n: number) => (n === 2 ? "las dos" : n === 3 ? "las tres" : "todas");
  // LAS REGLAS DEL RESPALDO SALEN DEL CONOCIMIENTO DEL CLIENTE (R-18). Con Depot,
  // el texto de siempre: la rotación cada 10.000 km, los 5 años de fábrica y
  // GITI «en ingreso» son datos de SU archivo. Un cliente sin esos datos no los
  // recibe: el modelo no puede prometer lo que el archivo no dice.
  const reglasDelRespaldo = (marcas: ReturnType<typeof respaldoCompleto>["marcas"]): string[] => {
    const { mantenimientoGratuito, rotacionCadaKm } = condicionesDelRespaldo();
    const km = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const incluido = mantenimientoGratuito && rotacionCadaKm
      ? ` — y ahí mismo ofreces el mantenimiento gratuito y la rotación cada ${km(rotacionCadaKm)} km incluidos`
      : "";
    const anios = [...new Set(marcas.map((m) => m.garantiaFabricaAnios))];
    const sinCondiciones = marcas.filter((m) => m.seguroMeses === null && m.kmPromedio === null).map((m) => m.marca);
    return [
      `El rendimiento en km es APROXIMADO y se dice así siempre, con su condición: depende del uso y del mantenimiento${incluido}.`,
      marcas.length
        ? `Di siempre «hasta X meses» de seguro, nunca «X meses» a secas. Son dos respaldos distintos: garantía de fábrica (${anios.length === 1 ? `${anios[0]} años` : "años según marca"}, defectos) y seguro contra daños (meses según marca) — no los mezcles.`
        : null,
      "NO detalles condiciones, exclusiones ni procedimiento del seguro. Si el cliente pregunta la letra chica o ya tiene una llanta dañada, escala con notificar_vendedor: tú no evalúas ni apruebas reclamos.",
      sinCondiciones.length
        ? `${sinCondiciones.join(", ")} está en ingreso y sin condiciones definidas: no la cotices ni le prometas plazos.`
        : null,
      "En uso de obra, cantera o carga pesada el rendimiento baja: dilo ANTES de dar la cifra.",
      "Nunca desprestigies la económica: se argumenta hacia arriba (la premium rinde más), no hacia abajo.",
    ].filter((r): r is string => Boolean(r));
  };
  const marcasConRespaldo = respaldoCompleto().marcas
    .filter((m) => m.seguroMeses !== null || m.kmPromedio !== null)
    .map((m) => m.marca);
  const respaldoMarcas = defineTool({
    name: "respaldo_marcas",
    description:
      `Origen, garantía de fábrica, seguro contra daños y rendimiento en km de cada marca${marcasConRespaldo.length ? ` (${marcasConRespaldo.map(enTitulo).join(", ")})` : ""}, con los argumentos para justificar la diferencia de precio entre niveles. Úsala SIEMPRE que el cliente pregunte cuánto dura una llanta, de dónde es una marca, qué garantía o seguro tiene, o por qué una cuesta más que otra — y también cuando dude entre dos niveles: el costo por kilómetro es el argumento más fuerte. Pasa la marca y el precio cotizado si los tienes para recibir el costo por km ya calculado.`,
    schema: z.object({
      marca: z
        .string()
        .nullable()
        .default(null)
        .describe(marcasConRespaldo.length
          ? `Marca puntual si la pregunta es sobre una (${marcasConRespaldo.join(", ")}). Null = ${cuantasEnLetras(marcasConRespaldo.length)}, para comparar.`
          : "Marca puntual si la pregunta es sobre una. Null = todas, para comparar."),
      precio_con_iva: z
        .number()
        .nullable()
        .default(null)
        .describe("Precio por llanta ya cotizado, si existe: devuelve el costo por km de esa marca."),
    }),
    run: async ({ marca, precio_con_iva }) => {
      const completo = respaldoCompleto();
      const una = marca ? respaldoDeMarca(marca) : null;
      const costo = marca && precio_con_iva ? costoPorKm(marca, precio_con_iva) : null;
      return JSON.stringify({
        ...(una ? { marca: una } : { marcas: completo.marcas }),
        ...(costo ? { costo_por_km: costo } : {}),
        servicios_incluidos: completo.serviciosIncluidos,
        // Conv 17804: «¿con tarjeta cuánto sube el valor?» → «no puedo
        // confirmar recargos por este medio», y el asesor tuvo que contestarlo
        // 22 minutos después. El dato estaba impreso en el pie de la pieza que
        // el bot acababa de mandar, como texto dibujado en la imagen.
        // Sin formas de pago confirmadas en la política, no se mandan (y el
        // modelo no las promete).
        ...(politicaDePagos() ? { formas_de_pago: politicaDePagos() } : {}),
        argumentos_para_subir_de_nivel: completo.argumentosParaSubirDeNivel,
        ejemplos_de_respuesta: completo.ejemplos,
        regla: reglasDelRespaldo(completo.marcas).join(" "),
      });
    },
  });

  const tiposDeLlanta = defineTool({
    name: "tipos_de_llanta",
    description:
      `Explica los tipos de llanta que maneja ${business.name} y cuándo conviene cada uno. Úsala cuando el cliente no sabe qué tipo necesita o pregunta la diferencia entre A/T, H/T, M/T, etc.`,
    schema: z.object({}),
    run: async () =>
      JSON.stringify({
        tipos: catalogoDeTipos().map((t) => ({
          tipo: t.clave, nombre: t.nombre, que_es: t.definicion,
          cuando_va: t.cuandoOfrecerla, cuando_no: t.noOfrecerlaSi,
        })),
        orden_de_marca: ordenDeMarca(),
        regla:
          "Usa estas definiciones tal cual; no inventes ventajas. Pregunta el uso del vehículo antes de recomendar un tipo.",
      }),
  });

  /**
   * La guía visual de la medida, con el aro marcado como dato clave.
   *
   * Existe porque «¿qué medida necesita?» es una pregunta que el cliente no
   * siempre sabe contestar, y responderle con más texto no ayuda: hay seis
   * números impresos en el costado y ninguno viene rotulado. La imagen convierte
   * la pregunta en algo que se resuelve mirando la llanta, y en la misma pieza
   * legitima la otra vía —mandar la foto— para el que ni así la ubica.
   *
   * No consulta el catálogo ni menciona precios: se manda ANTES de saber qué
   * llanta usa el cliente, que es cuando hace falta.
   */
  const guiaMedida = defineTool({
    name: "guia_medida",
    description:
      "Envía la imagen que explica cómo se lee la medida en el costado de la llanta, con el ARO (rin) marcado como el dato clave, y devuelve el texto que la acompaña. Úsala la PRIMERA vez que tengas que pedir la medida o el aro: en vez de preguntar en seco, el cliente ve dónde mirar. Y úsala SIEMPRE que el cliente diga que no sabe su medida, que no la encuentra, que no sabe dónde mirar o pregunte qué significan esos números — en ese caso pasa lo_pidio_el_cliente: true y se le manda otra vez aunque ya la haya recibido.",
    schema: z.object({
      aro: z
        .number()
        .int()
        .min(ARO_MIN)
        .max(ARO_MAX)
        .nullable()
        .default(null)
        .describe("Aro que el cliente YA dijo, si lo dijo. Cambia el pie de la imagen de «pídalo» a «confirmado». Null si todavía no lo sabes."),
      lo_pidio_el_cliente: z
        .boolean()
        .default(false)
        .describe("true SOLO si el cliente acaba de decir que no sabe la medida, que no la encuentra o que no sabe dónde mirar. false cuando la mandas tú por iniciativa propia al pedir la medida."),
    }),
    run: async ({ aro, lo_pidio_el_cliente }) => {
      // Sprint 3 (F-04, Competimotor): con la apertura corta la guía sale SOLO
      // si el cliente dice con sus palabras que no la sabe o no la encuentra.
      // Mandada de entrada (989, 1091, 290) o en cada ciclo a quien ya la dio
      // (432) frenaba la conversación; `lo_pidio_el_cliente` del modelo no basta.
      if (politica.aperturaCorta && !pideLaGuiaDeMedida(ctx.currentUserText)) {
        return JSON.stringify({ error: ERROR_GUIA_SIN_PEDIRLA });
      }
      // EL DATO ANTES QUE LA GUÍA (23-dic-2026): «que medida lleva un kia sportage
      // 2020?» recibió la infografía de cómo leer el costado, con las medidas de
      // ese carro en la tabla.
      if (ctx.medidasDelVehiculo?.length && !/\b(?:donde|como|encuentro|ubico|veo|significan?)\b/i.test(ctx.currentUserText ?? "")) {
        return JSON.stringify({
          error: "medidas_del_vehiculo_conocidas",
          medidas: ctx.medidasDelVehiculo,
          regla: `Las medidas de su vehículo ya se saben: ${ctx.medidasDelVehiculo.join(", ")}. No mandes la guía: díselas, llama fitment_vehiculo para mostrarle opciones y pídele que confirme cuál dice su llanta.`,
        });
      }
      // Mismo criterio que el candado de opciones: la pieza se manda una vez por
      // ciclo. Repetir una infografía que el cliente ya tiene en pantalla se lee
      // como que el bot no lo escuchó.
      //
      // Pero el candado es para el envío por INICIATIVA del bot. Si el cliente
      // dice «no sé dónde ver la medida», negarse a reenviarla es exactamente lo
      // contrario de escucharlo: pidió ayuda y se le contesta con un párrafo de
      // texto describiendo la imagen que existe y no se le manda. Pasó el 12-ago
      // en un chat que ya tenía cotización — la guía había salido al principio y
      // el candado la bloqueó justo cuando hacía falta.
      const [previa] = await sql<{ id: number }[]>`
        select id from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and type='image'
          and metadata->>'piece'='medida_guide'
        limit 1
      `;
      // QUIEN YA ESCRIBIÓ SU MEDIDA NO RECIBE LA GUÍA PARA ESCRIBIRLA (familia
      // 3, 19-oct): en el simulador, a «Si una foto» de quien había escrito
      // «245 60 15» y «235 60 15» le salió la guía y «si me confirma la medida
      // completa del costado…». Se le pregunta al hecho `medida_escrita`, y
      // `lo_pidio_el_cliente` del modelo NO alcanza para saltárselo (replay
      // final, 2 de 3 corridas): solo que el cliente lo pida con sus palabras.
      if (!pideLaGuiaDeMedida(ctx.currentUserText)) {
        const entrantes = await sql<{ content: string; metadata: unknown; created_at: Date }[]>`
          select content, metadata, created_at from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle} and direction='inbound' ${soloLoDelTurno()}
          order by created_at desc limit 20
        `;
        const escritas = [...new Set(mensajesDeLaVisitaActual(entrantes).flatMap((m) => medidasDelMensaje(m)))];
        if (escritas.length) {
          return JSON.stringify({
            error: `El cliente YA escribió su medida (${escritas.join(", ")}): no se la pidas ni le mandes la guía. Trabaja con esa medida (buscar_llanta / preparar_opciones) y contesta lo que preguntó.`,
          });
        }
      }
      // CON EL ARO YA DICHO, LA GUÍA NO REEMPLAZA LAS OPCIONES (conv 3,
      // 8-sep): «Una llanta ron 15» → guía + «confírmeme la medida completa»,
      // sin una sola llanta en pantalla. El aro alcanza para mostrar.
      const aroDelCiclo = aro ?? aroDadoPorElCliente(
        (await sql<{ content: string }[]>`
          select content from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle} and direction='inbound' ${soloLoDelTurno()}
          order by created_at asc
        `).map((m) => m.content),
      );
      if (aroDelCiclo && !lo_pidio_el_cliente) {
        const [opcionesPrevias] = await sql<{ id: number }[]>`
          select id from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and metadata->>'piece'='options'
          limit 1
        `;
        if (!opcionesPrevias) {
          return JSON.stringify({
            error: `El cliente YA dio el aro (${aroDelCiclo}) y todavía no vio ninguna opción: la guía de medida no reemplaza las opciones. Llama buscar_por_aro_y_tipo con aro ${aroDelCiclo} y muéstralas con preparar_opciones; la medida completa se afina después, si hace falta.`,
          });
        }
      }
      if (previa && !lo_pidio_el_cliente) {
        return JSON.stringify({
          error:
            "La guía de la medida ya salió en esta conversación por iniciativa tuya y el cliente la tiene en pantalla. No la repitas sola: pregúntale directo el aro o la medida, o dile que mande la foto del costado. (Si él dice que no sabe o no la encuentra, vuelve a llamarme con lo_pidio_el_cliente: true.)",
        });
      }

      const visual = await sendVisual(
        ctx.conversation.id,
        ctx.customerPhone,
        async () =>
          // Sin brandProfiles a propósito: la guía no muestra ni una marca.
          renderMedidaGuideImage({
            dateLabel: dateLabel(),
            aroDelCliente: aro,
            ...(await getPiecesConfig()),
          }),
        "Así se lee la medida en el costado de la llanta 🛞",
        `Medida-${business.name.replace(/\s/g, "")}.png`,
        "guía de medida",
      );
      await appendMessage(
        ctx.conversation.id,
        "assistant",
        visual.ok ? "Guía de medida enviada" : "Guía de medida NO enviada",
        visual.providerId,
        {
          type: "image",
          authorKind: "bot",
          status: visual.ok ? "sent" : "failed",
          metadata: { piece: "medida_guide", ...(visual.error ? { renderError: visual.error } : {}) },
        },
      );

      // Si la imagen no salió, el texto tiene que explicar solo lo que la pieza
      // explicaba. La petición nunca puede quedarse sin las dos vías.
      const pedido = aro
        ? `Con aro ${aro} ya podemos avanzar. Si me confirma la medida completa del costado (ej. 225/65R17), le cotizo exacto.`
        : "Lo que más necesito es el *aro* — el número después de la R (ej. la R*17* de 225/65R17). Sin ese dato no le puedo asegurar que la llanta entre.";
      return JSON.stringify({
        imagen_enviada: visual.ok,
        aro_del_cliente: aro,
        mensaje_para_enviar: composeBlocks(
          visual.ok
            ? pedido
            : `${pedido}\nLa medida está impresa en el costado de la llanta, en formato 225/65R17.`,
          "¿Me dice la medida, o prefiere mandarme una foto del costado y la leo yo? 📸",
        ),
        regla:
          "Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. La imagen ya explica los seis números: no los repitas en texto. Si el cliente contesta con el aro, con la medida o con una foto, sigue de una hacia las opciones.",
      });
    },
  });

  /**
   * La salida del callejón sin salida.
   *
   * Ticket 2150 del 8-ago-2026: el cliente escribió «xfavor ya le envío y q me
   * ayude con una cotización» y el bot contestó «apenas me envíe la foto con la
   * medida le hago la cotización». Tres turnos seguidos pidiendo lo mismo, cero
   * ofrecido. El dueño terminó mandando las opciones a mano.
   *
   * El prompt ya prohibía cerrar un turno con una petición sola, pero cuando no
   * hay medida NI aro NI vehículo no había una sola herramienta que el modelo
   * pudiera llamar: con las manos vacías lo único que le queda es preguntar, y
   * pregunta para siempre. Esta tool le da con qué contestar.
   *
   * Los dos pasos van aquí y no en el prompt porque son una decisión de negocio,
   * no un criterio del modelo: primero se pide el aro ofreciendo cuáles hay; si
   * el cliente vuelve a pedir sin darlo, se le muestra stock real y se le
   * explica por qué el aro manda. Que la pieza de la guía ya haya salido es el
   * rastro determinista de que "ya se le pidió una vez".
   */
  const opcionesSinMedida = defineTool({
    name: "opciones_sin_medida",
    description:
      "Úsala cuando el cliente pide opciones, precio o cotización y NO tienes medida, ni aro, ni vehículo. Ese pedido NUNCA se contesta solo con una pregunta: esta herramienta te dice qué toca según cuántas veces ya se lo pediste. La primera vez te devuelve los aros que sí hay en stock para que pidas el aro ofreciendo algo concreto; si el cliente ya lo pidió otra vez sin darlo, te devuelve una muestra real del stock para que la mandes con preparar_opciones y le expliques por qué el aro decide. Si el cliente SÍ dio un aro va buscar_por_aro_y_tipo, y si dio vehículo va fitment_vehiculo — esta es solo para cuando no hay nada.",
    schema: z.object({}),
    run: async () => {
      // Sprint 3 (F-04): con la apertura corta, una pregunta de las tres vías
      // en vez de la guía de entrada y de la muestra de medidas mezcladas.
      const pedidoCorto = await pedidoDeMedidaSinDatos(ctx.conversation.id);
      if (pedidoCorto) {
        return JSON.stringify({
          paso: "pedir_la_medida",
          mensaje_para_enviar: pedidoCorto,
          regla: "Responde exactamente con mensaje_para_enviar. Si el cliente contesta con la medida, una foto o su vehículo, sigue de una hacia las opciones.",
        });
      }
      await ensureCatalogReady();
      const aros = arosConStock();
      const rango = rangoDeAros(aros);

      // ¿Ya se le pidió el aro en este ciclo? La guía de medida es el rastro:
      // el prompt manda mandarla justo la primera vez que se pide la medida, así
      // que si ya salió, esta es la segunda vez que el cliente pregunta.
      const [guiaPrevia] = await sql<{ id: number }[]>`
        select id from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and type='image'
          and metadata->>'piece'='medida_guide'
        limit 1
      `;

      if (!guiaPrevia) {
        return JSON.stringify({
          paso: "pedir_el_aro",
          aros_en_stock: aros,
          rango_para_decir: rango,
          regla: rango
            ? `Todavía no se le ha pedido el aro con la guía. Manda guia_medida (con aro: null) y en el texto dile que manejamos del ${rango} — así la pregunta viene con una oferta y no en seco. NO llames preparar_opciones en este turno: sin aro no sabes qué mostrarle. Si el cliente contesta con el aro, sigues de una con buscar_por_aro_y_tipo.`
            : "Todavía no se le ha pedido el aro con la guía. Manda guia_medida (con aro: null). No prometas aros: hoy el catálogo no tiene stock que puedas nombrar.",
        });
      }

      // Segunda vez: ya se le pidió y volvió a pedir sin dar el aro. Aquí sí
      // sale la pieza, con stock real y el límite dicho en la misma respuesta.
      const muestra = muestraDelStock();
      if (!muestra.length) {
        return JSON.stringify({
          paso: "sin_stock_que_mostrar",
          regla:
            "El catálogo no tiene stock que mostrar. No inventes opciones: explícale en una línea que el aro es lo que decide si la llanta entra e invítalo a pasar por el local para medirlo.",
        });
      }
      return JSON.stringify({
        paso: "mostrar_muestra_e_invitar",
        opciones: muestra.map(toolItemDe(await cantidadDeLaFicha(ctx))),
        aros_en_stock: aros,
        rango_para_decir: rango,
        // Solo los nombres: la dirección escrita no se manda nunca (va el link
        // de Maps con ubicacion_locales), y si el modelo la ve, la escribe.
        locales: business.stores.map((s) => s.name),
        regla:
          "Llama preparar_opciones con estos códigos AHORA: el cliente pidió opciones dos veces y esta vez las ve. En el texto que acompaña la pieza van tres cosas y ninguna más: (1) que es una muestra de lo que manejamos, NO su medida; (2) en UNA línea, por qué el aro manda — si no coincide, la llanta no entra, y por eso no le puedes afirmar precio todavía; (3) la invitación a pasar por el local a que se lo midan. PROHIBIDO afirmar que estas llantas le sirven a su carro, y PROHIBIDO cotizar sobre ellas. Si en algún momento dice el aro o el vehículo, esto se descarta y vas por buscar_por_aro_y_tipo o fitment_vehiculo.",
      });
    },
  });

  const fitmentVehiculo = defineTool({
    name: "fitment_vehiculo",
    description:
      "Dado un vehículo (marca, modelo y año), investiga qué medidas le van y te devuelve YA las opciones del catálogo que puedes mandar. Úsala cuando el cliente no dio la medida. Si ya dio una medida escrita, esa manda y va buscar_llanta; si dio solo un aro sin vehículo, va buscar_por_aro_y_tipo. Si dijo aro Y vehículo, puedes usar cualquiera de las dos, pero si usas esta manda SIEMPRE el 'aro': con él la investigación distingue la generación correcta y las opciones salen mucho mejor apuntadas. Devuelve siempre 'opciones' con lo que hay en stock, así que nunca te quedas sin algo que ofrecer. Si necesitas la medida exacta puedes pedirla escrita O pedir una foto del costado de la llanta — las dos sirven, sabes leer fotos.",
    schema: z.object({
      marca: z.string().describe("Marca del vehículo, ej. Chevrolet"),
      modelo: z.string().describe("Modelo, ej. Sail, D-Max, Hilux"),
      anio: z.number().int().min(1950).max(2030).nullable().default(null),
      aro: z
        .number()
        .int()
        .min(12)
        .max(24)
        .nullable()
        .default(null)
        .describe("Aro en pulgadas si el cliente lo dijo (ej. 19 de 'para rin 19'). Null si no lo dijo. Mándalo siempre que lo sepas: es lo que distingue una versión de otra."),
    }),
    run: async ({ marca, modelo, anio, aro: aroDelModelo }) => {
      const vehicle = `${marca} ${modelo}${anio ? ` ${anio}` : ""}`.trim();
      await updateConversationFacts(ctx.conversation.id, { vehicle, ...(anio ? { vehicleYear: anio } : {}) });
      // LO QUE EL CLIENTE ESCRIBIÓ LE GANA A LA FICHA DEL VEHÍCULO (familia
      // 2-H, 28-sep). Una medida completa suya no se investiga ni se
      // reemplaza; su aro —o su media medida, «75 rin 15»— manda sobre lo que
      // la investigación diga del carro (conv 23160: 225/65R17 y 225/70R16 a
      // quien escribió rin 15). Ver `domain/medidaDelCliente.ts`.
      const entrantesDeLaVisita = await sql<{ content: string; created_at: Date }[]>`
        select content, created_at from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 12
      `;
      const textosDeLaVisita = [
        ...mensajesDeLaVisitaActual(entrantesDeLaVisita).map((m) => m.content).reverse(),
        ctx.currentUserText,
      ];
      const escritas = medidasEscritasPorElCliente(textosDeLaVisita);
      if (escritas.length) {
        const suya = escritas[escritas.length - 1];
        return JSON.stringify({
          error: "medida_escrita_por_el_cliente",
          medida_del_cliente: suya,
          regla: `El cliente YA escribió su medida (${escritas.join(", ")}): esa manda y no se cuestiona por el vehículo. `
            + `Búscala con buscar_llanta (${suya}) y muéstrale sus opciones. PROHIBIDO decirle que su medida no corresponde a su vehículo, `
            + "pedirle la medida otra vez o una foto. Solo si ahora pregunta por OTRO vehículo distinto, pídele la medida de ese.",
        });
      }
      const aro = aroParaFitment(aroDelModelo, textosDeLaVisita);
      const media = mediaMedidaVigente(textosDeLaVisita);
      const result = await researchVehicleFitment(marca, modelo, anio, aro);
      const deFitment = await opcionesDeFitment(result, aro, await usoDeLaVisita());
      const { avisoTipo, origen, medidasConStock, medidasAgotadas, medidasDescartadas } = deFitment;
      // Con media medida, del aro solo sirve su perfil: lo demás no es suyo.
      const opciones = media
        ? deFitment.opciones.filter((item) => item.size?.aspect === media.perfil && item.size?.rim === media.aro)
        : deFitment.opciones;

      // El caso «o rin 15 o rin 17». Solo se calcula cuando el cliente NO dijo
      // su aro: si lo dijo, la ambigüedad ya la resolvió él y recordársela sería
      // devolverle una duda que no tiene.
      const arosPosibles = arosDeCandidatos(result.candidatos);
      const arosConStock = arosDeMedidas(medidasConStock);
      const invitacionAro = aro ? null : invitacionPorAroAmbiguo(result.vehicle, arosConStock);

      // El candado: la respuesta lleva opciones aunque la investigación haya
      // fallado. Lo único que cambia es qué puede AFIRMAR el vendedor sobre
      // ellas, y eso lo dice `origen_opciones` junto con su regla.
      const reglaOrigen = origen ? REGLA_POR_ORIGEN[origen] : null;
      return JSON.stringify({
        encontrado: result.status !== "not_found",
        medidas: result.sizes,
        aros_posibles: arosPosibles,
        aros_con_stock: arosConStock,
        ...(invitacionAro ? { invitacion_por_aro_ambiguo: invitacionAro } : {}),
        // Cada medida con su respaldo: el vendedor necesita saber cuál puede
        // defender y cuál solo ofrecer con reservas.
        candidatos: result.candidatos.map((c) => ({ medida: c.medida, confianza: c.confianza, porque: c.porque })),
        compatibilidad_confirmada: result.status === "verified",
        estado: result.status,
        aro_del_cliente: aro,
        nota: result.note,
        fuentes: result.sources,
        medidas_con_stock: medidasConStock,
        medidas_agotadas: medidasAgotadas,
        medidas_descartadas_por_confianza: medidasDescartadas,
        opciones: opciones.map(toolItemDe(await cantidadDeLaFicha(ctx))),
        ...(avisoTipo ? { aviso_tipo: avisoTipo } : {}),
        origen_opciones: origen,
        siguiente_pregunta: result.nextQuestion,
        regla: [
          media
            ? `El cliente ya escribió perfil ${media.perfil} y aro ${media.aro}: falta SOLO el ancho. Pregúntale solo el ancho (ej. 205/${media.perfil}R${media.aro}), nombrando lo que ya dio. PROHIBIDO ofrecerle otro aro u otro perfil, aunque sea lo que la ficha del vehículo diga.`
            : null,
          opciones.length
            ? "En 'opciones' ya tienes llantas reales del catálogo, listas para preparar_opciones sin volver a buscar: mándalas. PROHIBIDO llamar generar_cotizacion en este turno — la medida salió del vehículo, no del cliente — y PROHIBIDO cerrar con el menú de preferencia: el cierre pide la medida completa (escrita del filo de la llanta, ej. 225/65R17, o una foto del costado). Cuando la mande, búscala con buscar_llanta y ahí sí cotizas."
            : "No hay una medida confiable para ese vehículo en el catálogo con stock. NO mandes una muestra al azar ni cotices: pide la medida completa escrita del filo de la llanta (ej. 225/65R17) o una foto del costado; si el cliente no la ubica, manda guia_medida. Ofrece también pasar por el local a medirla.",
          medidasDescartadas.length
            ? `Medidas que la investigación trajo con confianza BAJA y por eso NO se ofrecen: ${medidasDescartadas.join(", ")}. No las nombres como si fueran las de su carro.`
            : null,
          reglaOrigen,
          avisoTipo ? `AVISO DE TIPO (obligatorio decirlo): ${avisoTipo}` : null,
          result.sources.length ? "Menciona la fuente cuando afirmes una medida." : null,
          // El aro ambiguo se resuelve en el local, no por chat: preguntar la
          // versión a alguien que no la sabe mata la conversación, y con stock
          // en los dos aros la duda es un motivo para venir, no un bloqueo.
          invitacionAro
            ? `Ese vehículo tiene DOS aros de fábrica y hay stock para los dos. Di 'invitacion_por_aro_ambiguo' tal cual en vez de preguntar la versión, y cierra invitándolo a pasar. No elijas un aro por él ni afirmes que su carro usa uno solo.`
            : null,
          "Si necesitas la medida exacta, pídela de las dos formas: escrita del filo de la llanta (ej. 225/65R17) o una foto del costado. Sabes leer fotos, así que la foto es una vía válida y para mucha gente es la más fácil. Si el cliente no ubica la medida, manda guia_medida: la imagen le muestra dónde está el aro.",
        ]
          .filter(Boolean)
          .join(" "),
      });
    },
  });

  const prepararOpciones = defineTool({
    name: "preparar_opciones",
    description:
      (politica.recomendacionPorMarca
        ? "Envía la imagen de opciones al cliente y devuelve el texto corto que la acompaña. Úsala después de confirmar la medida. Manda los códigos que te dio buscar_llanta (la lámina la elige el sistema por marca y la herramienta la recalcula). Elige UNA"
        : "Envía la imagen de opciones al cliente y devuelve el texto corto que la acompaña. Úsala después de confirmar la medida. Manda como máximo TRES: una premium, una de equilibrio y una económica — más opciones confunden y bajan el cierre. Elige UNA")
      + " como recomendación con un motivo concreto: la herramienta decide sola si el texto la ofrece o ya se la entrega (se la entrega cuando el cliente pidió precio o pidió que le recomienden). Responde con el texto que devuelve, sin reescribir precios.",
    schema: z.object({
      codes: z.array(z.string().min(1)).min(1).max(6),
      nombre_cliente: z.string().default("Cliente"),
      recomendado: z
        .string()
        .min(1)
        .describe(
          "Código de la opción que TÚ recomiendas, de entre las de codes. Se entrega en este turno si el cliente ya pidió precio o recomendación; si no, queda guardada para cuando la pida.",
        ),
      motivo: z
        .string()
        .min(8)
        .max(140)
        .describe(
          "Una sola frase de por qué esa: el criterio real (uso, duración, precio). Sin inventar ventajas técnicas no verificadas. Es lo que acompaña a la recomendación cuando se entrega.",
        ),
      cantidad: z
        .number()
        .int()
        .min(1)
        .max(500)
        .nullable()
        .default(null)
        .describe(
          "Cantidad de LLANTAS que el cliente pidió de forma inequívoca. Null si no dijo cantidad o si el número pertenece al modelo del carro, una hora, las marcas/opciones o el menú. Sin cantidad se usa el juego de 4 llantas; PROHIBIDO preguntar.",
        ),
    }),
    run: async ({ codes, nombre_cliente, recomendado, motivo, cantidad }) => {
      await ensureCatalogReady();
      // LA FOTO YA ES LA LÁMINA (F-06 / N2, chats 1456 y 538): «Me podria enviar
      // una foto» → la misma lámina y el mismo texto, tres veces en tres minutos.
      // Si el cliente pide foto y la última lámina del ciclo ya trae estas mismas
      // llantas, no se reenvía: se dice en una línea y se ofrece algo nuevo.
      if (politica.casosSueltosF06 && pideFotos(ctx.currentUserText)) {
        const [ultima] = await sql<{ codes: unknown }[]>`
          select metadata->'codes' as codes from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and metadata->>'piece'='options'
          order by created_at desc, id desc limit 1
        `;
        const yaMostradas = Array.isArray(ultima?.codes) ? ultima.codes.map(String) : [];
        // Las mismas llantas (o casi: el modelo suele sumar una que la lámina igual recorta).
        const nuevas = codes.filter((c) => !yaMostradas.includes(c)).length;
        console.log(`📷 Conv ${ctx.conversation.id}: pide fotos; ya mostradas ${yaMostradas.join(",") || "ninguna"}, pedidas ${codes.join(",")}.`);
        if (yaMostradas.length && nuevas < codes.length / 2) {
          return JSON.stringify({
            error: "foto_ya_enviada",
            regla: `La imagen de opciones que el cliente ya recibió ES la foto de ${yaMostradas.length > 1 ? "esas llantas" : "esa llanta"}: PROHIBIDO reenviarla o repetir el mismo texto. Dilo en UNA línea («La imagen que le mandé arriba es la foto de la llanta 👆») y ofrece algo nuevo: que ${politica.asesorEnReglas} le mande fotos reales de la llanta (llama notificar_vendedor con motivo caso_sin_resolver: «pide fotos reales»), o ver otra opción.`,
          });
        }
      }
      let encontrados = codes
        .map((code) => findByCode(code))
        .filter((product): product is NonNullable<typeof product> => Boolean(product));
      if (!encontrados.length) {
        return JSON.stringify({ error: "No se encontraron los productos seleccionados" });
      }
      // Los atajos («¿cuál me recomienda?» sobre la última lámina) llegan sin el dato y le
      // reenviaban la 265/70R16 de la pregunta anterior a la Tucson (24-dic-2026): se lee aquí.
      const conAjenas = { ...ctx, medidasAjenas: ctx.medidasAjenas ?? await medidasAjenasDelChat(ctx.conversation.id, ctx.conversation.current_cycle) };
      const ajena = encontrados.map((p) => errorDeMedidaAjena(conAjenas, p.sizeLabel)).find(Boolean);
      if (ajena) return ajena;
      // SABIENDO LAS MEDIDAS DE SU CARRO, LA LÁMINA SOLO LLEVA ESAS (24-dic-2026). A la
      // Tucson 2021 le salían una 215/60R17 y una 225/65R17 «del mismo aro», y al lado el
      // texto decía cuáles usa. `medidasDelVehiculo` está vacío si él dio su medida o su aro.
      const deSuCarro = ctx.medidasDelVehiculo ?? [];
      if (deSuCarro.length) {
        const leQuedan = encontrados.filter((p) => medidaEstaPedida(p.sizeLabel, deSuCarro));
        const enCatalogo = leQuedan.length ? [] : deSuCarro
          .flatMap((m) => { const t = parseTireSize(m); return t ? searchBySize(t) : []; })
          .filter((p) => p.availability !== "out" && medidaEstaPedida(p.sizeLabel, deSuCarro));
        if (leQuedan.length) encontrados = leQuedan;
        else if (enCatalogo.length) {
          return JSON.stringify({
            error: "no_son_de_su_vehiculo",
            medidas_de_su_vehiculo: deSuCarro,
            opciones: enCatalogo.slice(0, 6).map(toolItemDe(cantidad ?? JUEGO_COMPLETO)),
            regla: "Esos códigos son de medidas que su carro no usa. Llama preparar_opciones con los de 'opciones' que mejor le sirvan para el uso que dijo.",
          });
        }
      }
      // Tope de tres, una por escalón de marca. El cliente lo pidió explícito:
      // seis opciones confunden y el cliente termina sin elegir ninguna.
      // CANDADO 2 — respeto del tipo pedido. El 6-ago-2026 (ticket 1286) el
      // cliente pidió «265/70/17 AT» y recibió un FALKEN WILDPEAK M/T y una
      // KENDA sin tipo verificado: dos de tres no eran lo que pidió. El modelo
      // elige los códigos, pero el filtro por tipo no se negocia.
      const inbound = await sql<{ content: string; created_at: Date }[]>`
        select content, created_at from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 12
      `;
      const restricciones = restriccionesDeLlanta([
        ...mensajesDeLaVisitaActual(inbound).map((m) => m.content).reverse(),
        ctx.currentUserText,
      ]);
      // LA LÁMINA DE QUIEN PIDIÓ CARGA SOLO LLEVA LLANTAS DE CARGA (F-06, 1717:
      // «195R15C» → HAIDA RUNSPIRIT 195/45R15 y TOURADOR 195/60R15 de auto). Es la
      // puerta única de la lámina: venga de la herramienta que venga el código.
      const pideCargaLamina = politica.casosSueltosF06 === true
        && [ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)].some((t) => pideLlantaDeCarga(t));
      if (pideCargaLamina && !encontrados.some((p) => esLlantaDeCarga(p))) {
        const deCargaEnLaMedida = encontrados[0]?.size?.rim
          ? searchByRim(encontrados[0].size.rim).filter((p) => p.stock > 0 && esLlantaDeCarga(p)
            && (!encontrados[0].size?.width || p.size?.width === encontrados[0].size.width))
          : [];
        return JSON.stringify({
          error: "no_son_de_carga",
          ...(deCargaEnLaMedida.length ? { de_carga_con_stock: deCargaEnLaMedida.slice(0, 3).map(toolItemDe(cantidad ?? 4)) } : {}),
          regla: deCargaEnLaMedida.length
            ? "El cliente pidió llanta de CARGA (C / LT) y esos códigos son de pasajero. Llama preparar_opciones con los de 'de_carga_con_stock' (son de carga y de su ancho y aro)."
            : "El cliente pidió llanta de CARGA (C / LT) y esos códigos son de pasajero: PROHIBIDO mostrárselos. Dígale que un asesor le revisa la de carga y llama notificar_vendedor (caso_sin_resolver).",
        });
      }
      const encontradosPermitidos = encontrados.filter(
        (product) => !violaRestriccionesDeLlanta(product.sizeLabel, restricciones)
          && (!pideCargaLamina || esLlantaDeCarga(product)),
      );
      if (!encontradosPermitidos.length) {
        return JSON.stringify({
          error: "opciones_rechazadas_por_el_cliente",
          anchos_rechazados: restricciones.anchosRechazados,
          regla:
            "PROHIBIDO reenviar, recomendar o cotizar esas opciones: el cliente ya rechazó ese ancho por calce, roce o consumo. Busca una medida que respete su restricción o deriva al asesor si el calce requiere confirmación.",
        });
      }
      // EL ARO DEL CLIENTE MANDA. 31-ago (conv 3 c20): venía de «una rin 15»,
      // rechazó el 185, y el modelo barato buscó una 205/55R16 inventada — la
      // pieza salió con aro 16 para un cliente de aro 15. El aro dicho por el
      // cliente es un dato suyo: una opción de otro aro solo pasa si él nombró
      // esa medida completa con sus propias palabras.
      const textosDeLaVisita = [
        ...mensajesDeLaVisitaActual(inbound).map((m) => m.content).reverse(),
        ctx.currentUserText,
      ];
      const aroVigente = aroVigenteDeLaVisita(textosDeLaVisita);
      // Una sola regla, en `domain/medidaDelCliente`: del aro vigente (y de su
      // perfil si dio media medida), o una medida completa que él nombró. La
      // versión de aquí dejaba pasar todo cuando no había medida completa
      // (conv 23160: «75 rin 15» → 225/65R17 y 225/70R16).
      const coherentes = respetanElAroDelCliente(encontradosPermitidos, textosDeLaVisita);
      if (aroVigente && !coherentes.length) {
        return JSON.stringify({
          error: "opciones_de_otro_aro",
          aro_del_cliente: aroVigente,
          aros_de_las_opciones: [...new Set(encontradosPermitidos.map((p) => p.size?.rim).filter(Boolean))],
          regla: (() => {
            const media = mediaMedidaVigente(textosDeLaVisita);
            return media
              ? `El cliente escribió perfil ${media.perfil} y aro ${media.aro}: falta SOLO el ancho (el primer número, ej. 205/${media.perfil}R${media.aro}). `
                + "Pregúntale solo eso, nombrando lo que ya dio. PROHIBIDO mostrarle otro aro, otro perfil o las medidas de la ficha de su vehículo."
              : `El cliente pidió aro ${aroVigente} y TODAS estas opciones son de otro aro: no se le mandan. `
                + `Busca con buscar_por_aro_y_tipo (aro: ${aroVigente}) y arma la pieza con lo que esa búsqueda devuelva; `
                + "si ahí no hay nada que respete lo que pidió, díselo con todas las letras en vez de mostrarle otra cosa.";
          })(),
        });
      }
      const tipoPedido = tipoSolicitadoEn([
        ctx.currentUserText,
        ...inbound.map((m) => m.content),
      ]);
      let avisoTipo: string | null = null;
      // COMPETIMOTOR (`politica.recomendacionPorMarca`): con UNA sola medida en
      // juego, la lámina no sale de los códigos que eligió el modelo sino de TODA
      // esa medida en el catálogo; los filtros de siempre (tipo, cantidad, uso)
      // corren igual sobre ella y al final la regla por marca elige (más abajo).
      const reglaPorMarca = politica.recomendacionPorMarca;
      const medidaUnica = coherentes[0]?.sizeLabel && coherentes.every((p) => p.sizeLabel === coherentes[0].sizeLabel)
        ? coherentes[0]
        : null;
      const poolDeLaMedida = reglaPorMarca && medidaUnica?.size
        ? searchBySize(medidaUnica.size, { tipo: tipoPedido, dicho: textosDeLaVisita }).filter(
            (p) => p.sizeLabel === medidaUnica.sizeLabel && !violaRestriccionesDeLlanta(p.sizeLabel, restricciones),
          )
        : null;
      let candidatos = poolDeLaMedida?.length ? poolDeLaMedida : coherentes;
      if (tipoPedido) {
        const coinciden = coherentes.filter(
          (p) => tipoDeProducto(p.code, p.design, p.name) === tipoPedido,
        );
        const resto = coherentes.filter((p) => !coinciden.includes(p));
        if (coinciden.length >= 2) candidatos = coinciden;
        else if (coinciden.length === 1) candidatos = [...coinciden, ...resto];
        else {
          avisoTipo = `El cliente pidió ${tipoPedido} y ninguna de estas opciones es de ese tipo verificado: dilo en una línea y ofrece lo más cercano.`;
        }
      }
      // Solo se enseña lo que alcanza para la compra (Joaquín, 26-ago): con
      // menos de un juego, elegir esa opción termina en un aviso de stock corto
      // que desdice la pieza. Va ANTES del tope de tres para que las tres que
      // se muestran sean tres vendibles. Ver `opcionesQueAlcanzan`.
      const [filaDeLaFicha] = await sql<{ selected_quantity: number | null }[]>`
        select selected_quantity from conversations where id=${ctx.conversation.id}
      `;
      const fichaDeLaCantidad = cantidadValidaDeLaFicha(filaDeLaFicha?.selected_quantity);
      // Sin cantidad declarada, sin ficha y sin número en el mensaje de ESTE turno, lo que el
      // cliente dijo antes en el ciclo («tres llantas» en el mensaje de la medida) sigue siendo
      // suyo: el chat 40137 (9-nov) lo dijo junto a la medida y la ficha quedó vacía, el menú
      // salió por 4. Es texto del CLIENTE (nunca del bot) leído con el lector único.
      const dichaAntes = cantidad == null && fichaDeLaCantidad === null
        ? (await cantidadDelCliente(ctx.conversation.id, ctx.currentUserText, ctx.mensajeCitado)).cantidad
        : null;
      const cantidadResuelta = cantidadParaPrepararOpciones({
        declarada: cantidad,
        guardada: fichaDeLaCantidad ?? dichaAntes,
        textoActual: ctx.currentUserText,
        ultimoMensajeNuestro: await lastOutboundText(ctx.conversation.id),
        mensajeCitado: ctx.mensajeCitado,
      });
      // Convs 11366, 11005 y 11357, 26–27-ago-2026: antes el webhook escribía
      // 5 por «Arrizo 5», 3 por «las 3 marcas» y 5 por «pasado las 5» ANTES de
      // que el agente entendiera el mensaje. Ahora la ficha se toca aquí: por
      // argumento estructurado o, si el modelo lo omitió, por una frase que el
      // respaldo reconoce sin ambigüedad. El default 4 no se finge confirmado.
      if (cantidadResuelta.guardar || (cantidadResuelta.origen === "ficha" && fichaDeLaCantidad === null)) {
        await updateConversationFacts(ctx.conversation.id, {
          selectedQuantity: cantidadResuelta.cantidad,
        });
      }
      const vendibles = opcionesQueAlcanzan(
        candidatos, cantidadResuelta.cantidad,
      );
      // NINGUNA con stock: no se dibuja la pieza. Antes esto era imposible
      // —la red de emergencia devolvía todo— y por eso salían llantas
      // rotuladas «Sin stock» en la vitrina (conv 11302, 27-ago). Decirlo en
      // una línea y ofrecer al asesor vende más que una imagen de lo que no hay.
      if (!vendibles.length && politica.nuncaDecirNoHay) {
        // Competimotor (F-01, 560): lo más cercano que SÍ hay va con la orden,
        // y el pedido queda marcado para el aviso al asesor.
        const pedida = medidaUnica?.size ?? candidatos[0]?.size ?? null;
        const cercanas = lasMasCercanasConStock(pedida, new Set(candidatos.map((p) => p.code)));
        return conSinNoHay(JSON.stringify({
          error: "sin_stock_en_la_medida",
          regla: reglaDeLasMasCercanas(cercanas),
        }), { medida: pedida ? formatTireSize(pedida) : null, tipo: tipoPedido || null, marca: null, aro: pedida?.rim ?? null });
      }
      if (!vendibles.length) {
        return JSON.stringify({
          error: "sin_stock_en_la_medida",
          regla: "NINGUNA de esas llantas tiene stock. NO mandes la pieza de opciones. "
            + "Dile al cliente en una línea que en esa medida no hay stock ahora mismo, "
            + "ofrécele que el asesor se lo confirme o consiga por pedido, y pregúntale "
            + "si quiere que le busques una medida equivalente.",
        });
      }
      // Tope de tres, una por escalón de marca. El cliente lo pidió explícito:
      // seis opciones confunden y el cliente termina sin elegir ninguna.
      // EL USO DECLARADO TAMBIÉN MANDA SOBRE LO QUE EL MODELO ELIGIÓ. Él escoge
      // los códigos (de una lista por precio) y una Kenda KR29 M/T salió como
      // «la económica» de quien pidió ciudad y «NO todoterreno» (21-sep, 10
      // chats). Un tipo pedido explícito ya filtró arriba y manda sobre el uso.
      const usoDelCliente = tipoPedido
        ? null
        : usoDeLosTextos([ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)]);
      const tipoDe = (p: { code: string; design: string; name?: string }) => normalizarTipo(tipoDeProducto(p.code, p.design, p.name) ?? "");
      let porUso = separarPorUso(vendibles, usoDelCliente, tipoDe);
      // El modelo pudo mandar UNA sola (la KR29 M/T para «lodo, pantanero») aunque
      // en esa misma medida hay compatibles vendibles que no eligió (una R/T).
      // Se completa desde el catálogo, con la misma medida y lo que alcanza.
      if (porUso.avisoTipo && usoDelCliente && vendibles[0]?.size) {
        const yaEstan = new Set(vendibles.map((p) => p.code));
        // Y su medida en pulgadas, si el negocio la vende como la suya
        // (Competimotor, conv 469: 235/75R15 «tipo pantaneras» → FALKEN
        // WILDPEAK M/T 30X9.5R15). Antes de rellenar con otro tipo.
        const enPulgadas = pulgadasEquivalentes(vendibles[0].sizeLabel).flatMap((etiqueta) =>
          searchByLabel(etiqueta));
        const extras = opcionesQueAlcanzan(
          conStock([...searchBySize(vendibles[0].size), ...enPulgadas]).filter((p) => !yaEstan.has(p.code)),
          cantidadResuelta.cantidad,
        );
        if (extras.length) {
          const ampliado = separarPorUso([...vendibles, ...extras], usoDelCliente, tipoDe);
          // Solo se toma lo que suma compatibles: no se cuelan otros tipos por esta vía.
          const nuevos = new Set(ampliado.compatibles.map((p) => p.code));
          const sumados = extras.filter((p) => nuevos.has(p.code));
          if (sumados.length) porUso = separarPorUso([...vendibles, ...sumados], usoDelCliente, tipoDe);
        }
      }
      porUso = sinAvisoDeMas(porUso);
      if (porUso.avisoTipo) avisoTipo = [avisoTipo, porUso.avisoTipo].filter(Boolean).join(" ");
      const delUso = porUso.avisoTipo ? [...porUso.compatibles, ...porUso.otros] : porUso.compatibles;
      // La regla por marca reemplaza el tope de tres por escalón: Falken, Winrun,
      // Kenda + la de mayor inventario; «qué más tiene» → las que no vio, hasta
      // 10 en total; una marca nombrada → esa marca. Sin la regla, como siempre.
      const porMarca = poolDeLaMedida?.length && medidaUnica?.sizeLabel
        ? await seleccionPorMarca(delUso, medidaUnica.sizeLabel)
        : null;
      if (porMarca && !porMarca.opciones.length) {
        // Ya vio todo lo que alcanza en esa medida: no hay lámina que mandar.
        return JSON.stringify({
          imagen_enviada: false,
          recomendacion_entregada: false,
          mensaje_para_enviar:
            `En *${medidaUnica!.sizeLabel}* ya le mostré todas las opciones que tengo para su compra (${porMarca.vistos.size}).\n---\n¿Le cotizo alguna de las que vio, o quiere que el asesor le consiga otra marca?`,
          regla: "Responde usando exactamente mensaje_para_enviar. NO llames generar_cotizacion ni vuelvas a llamar preparar_opciones: el cliente pidió más opciones y ya las vio todas.",
        });
      }
      // Promociones por cantidad del panel (4x3, precio por llanta…): la lámina
      // y la lista muestran el precio de la cantidad que se está cotizando, el
      // mismo que después firma la cotización. Sin promo, es la misma llanta.
      const products = (porMarca ? porMarca.opciones : delUso.length > 3 ? tresOpciones(delUso) : delUso)
        .map((p) => productoParaCantidad(p, cantidadResuelta.cantidad));

      // CANDADO 3 — la medida de lo que se enseña. El 13-ago (chat 5499) el
      // cliente pidió 265/70R16 y esta pieza salió con 215/60R16, 245/70R16 y
      // 225/70R16: tres medidas, ninguna la suya, y rotulada con la de la
      // primera. Aquí no se bloquea —enseñar equivalencias es válido y a veces
      // es la única venta posible— pero deja de ser silencioso: el agente
      // recibe la orden de decir que son de otra medida, y la imagen no se
      // rotula con una medida que no representa a todas.
      const medidasMostradas = medidasDeProductos(products);
      const [medidaDeLaConversacion] = await sql<{ tire_size: string | null }[]>`
        select tire_size from conversations where id=${ctx.conversation.id}
      `;
      // Misma ventana que el candado de la cotización: lo que pidió en otra
      // visita no vuelve «de su medida» a una llanta que no lo es.
      // Con un aro vigente, las medidas de otro aro ya no son «su medida»
      // (12-sep, Qashqai tras 32x10.50 y 33x12.50). Ver `medidasDelAro`.
      const permitidasOpciones = medidasDelAro(medidasPermitidas(
        [ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)],
        medidaDeLaConversacion?.tire_size,
        // Dos medidas de distinto aro en el MISMO mensaje: las dos son suyas. Con solo la
        // última, la 225/60R17 que pidió salía con «en 235/55R18 no me queda» (24-dic).
      ), new Set(medidasEnTexto(ctx.currentUserText ?? "").map(aroDeLaMedida)).size > 1 ? null : aroVigente);
      const fueraDeMedida = products.filter(
        (p) => !medidaEstaPedida(p.sizeLabel, permitidasOpciones),
      );
      // Lo que el cliente pidió además de la medida, en todo el ciclo: hacia
      // dónde moverse (22492, «más ancha») y la carga (26218, «Extra Load»).
      // Sin esto el juez declaraba equivalente lo que no le servía.
      const textosDelCiclo = [...inbound.map((m) => m.content).reverse(), ctx.currentUserText ?? ""];
      const requisitosDelCliente = {
        direccion: direccionVigente(textosDelCiclo),
        carga: requisitoDeCarga(textosDelCiclo),
      };
      const avisoMedida = fueraDeMedida.length
        ? `OJO: el cliente pidió ${permitidasOpciones.join(" o ")} y ${
            fueraDeMedida.length === products.length ? "NINGUNA de estas opciones es de esa medida" : "algunas de estas opciones son de otra medida"
          } (${fueraDeMedida.map((p) => `${p.design} es ${p.sizeLabel}`).join("; ")}). ` +
          "Dilo con todas las letras en tu respuesta —«en su medida no me queda, estas son equivalentes que sí le entran»— y nombra la medida de cada una. " +
          "NUNCA le digas que son de su medida, y no cotices ninguna hasta que él acepte la equivalencia." +
          (() => {
            const noEquivalen = fueraDeMedida.filter((p) => porQueNoEquivale(permitidasOpciones, p, requisitosDelCliente) !== null);
            return noEquivalen.length
              ? ` Y OJO: ${noEquivalen.map((p) => `${p.design} ${p.sizeLabel}`).join(", ")} NO ${noEquivalen.length > 1 ? "son equivalentes" : "es equivalente"} (otro aro, fuera del 3 % de diámetro, no monta en el mismo rin, no lleva la carga que pidió o no va hacia donde pidió): PROHIBIDO llamarla «equivalente», decir que «le entra» o que es «de su aro».`
              : "";
          })()
        : null;
      // La aclaración va HORNEADA en el mensaje, no solo en la regla: este
      // turno sale verbatim por exactToolReply, así que el modelo nunca tiene
      // oportunidad de agregarla. Confiar en la regla fue el hueco que el
      // guardián corrigió 12 veces en la semana del 14-ago («el borrador no
      // aclara que son equivalentes»): la orden existía y nadie podía cumplirla.
      // SIN MEDIDA DEL CLIENTE, LA LÁMINA DICE DE QUÉ MEDIDAS ES.
      //
      // El aviso de equivalentes necesita una medida pedida contra la cual
      // comparar. Cuando el cliente solo dio el aro —o su carro— no hay tal
      // medida, `sizeLabel` sale nulo y la lámina viaja muda: tres tarjetas de
      // tres medidas distintas bajo el título «Opciones disponibles». Así
      // salieron 36 de las 152 láminas de la semana del 8 al 11-sep, y con
      // ellas las cotizaciones de las convs 17668, 18121, 18262 y 18555: el
      // cliente eligió «la 3» creyendo que era la suya.
      //
      // No se le puede decir cuál es su medida —no la sabemos— pero sí que las
      // de la pantalla no son una sola, que cada tarjeta trae la suya, y que
      // hace falta la del costado para asegurar el calce.
      const medidasEnPantalla = [...new Set(products.map((p) => p.sizeLabel).filter(Boolean))] as string[];
      // «Sin medida» incluye la medida sin perfil («235 rin 15» → 235R15, conv
      // 19354 del 4-nov): el cliente dio ancho y aro, las 235/75R15 y 235/60R15
      // SÍ son lo pedido, pero mezclan perfil y hay que decirlo — no «no me
      // queda disponibilidad exacta», que era falso.
      const pidioSinPerfil = permitidasOpciones.length > 0 &&
        permitidasOpciones.every((m) => extractTireSizes(m)[0]?.aspect === null);
      const avisoSinMedidaPedida = (!permitidasOpciones.length || (pidioSinPerfil && !fueraDeMedida.length)) && medidasEnPantalla.length > 1
        ? avisoDeMedidasDistintas(medidasEnPantalla)
        : null;
      // «EQUIVALENTE» LO DICE EL JUEZ, NO LA LÁMINA (familia 1-B, 22-24 sep):
      // todo lo que no era su medida salía rotulado «equivalentes de su aro»
      // — una 165/65R13 a quien pidió aro 14 (conv 22533), una 165R14 a quien
      // tenía 205/60R13 (conv 22492). Ver `domain/equivalenciaEnTexto.ts`.
      const avisoDeMedida = avisoDeMedidaEnOpciones({
        permitidas: permitidasOpciones,
        fueraDeMedida,
        totalMostradas: products.length,
        ...requisitosDelCliente,
      });
      // QUÉ CAMBIA CON LA TALLA DE AL LADO, EN UNA FRASE (checklist v3, R-25):
      // «equivalentes de su aro» no le dice al cliente en qué se diferencia de
      // la suya. Va horneado acá, no en la regla, por lo mismo que el aviso.
      const queCambiaLaEquivalente = avisoDeMedida.avisoCliente && permitidasOpciones.length === 1
        ? avisoDeMedida.equivalentes.slice(0, 2)
            .map((medida) => ({ medida, cambio: queCambiaConLaEquivalente(permitidasOpciones[0], medida) }))
            .filter((e) => e.cambio)
            .map((e) => `La ${e.medida} ${e.cambio}.`)
            .join(" ")
        : "";
      const avisoMedidaCliente = avisoDeMedida.avisoCliente
        ? [avisoDeMedida.avisoCliente, queCambiaLaEquivalente].filter(Boolean).join(" ")
        : avisoSinMedidaPedida;

      // CANDADO 1 — solo el doble envío del MISMO turno. Nació el 6-ago
      // (tickets 1288 y 1415: la misma pieza salió 4 veces) como un candado de
      // 120 minutos; el 1-sep Manuel lo redujo a un minuto porque bloqueaba la
      // pieza justo cuando el cliente pedía la recomendación, y el modelo la
      // escribía en texto repetido. Ver domain/opcionesCandados.ts.
      const sizeLabelActual = products[0]?.sizeLabel ?? null;
      const [previo] = await sql<{ metadata: Record<string, unknown> | null; content: string; minutos: number }[]>`
        select content, metadata,
               extract(epoch from (now() - created_at))/60 as minutos
        from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and type='image'
          and metadata->>'piece'='options'
          -- Solo lo que salió en ESTE turno: después del último mensaje del
          -- cliente. Una pieza de un turno anterior nunca bloquea (1-sep).
          and created_at > coalesce(
            (select max(created_at) from messages
             where conversation_id=${ctx.conversation.id} and direction='inbound' ${soloLoDelTurno()}),
            'epoch'::timestamptz)
        order by created_at desc limit 1
      `;
      const previoNormalizado = previo
          ? {
            sizeLabel:
              (previo.metadata?.sizeLabel as string | undefined) ??
              medidaDesdeContenido(previo.content),
            minutos: Number(previo.minutos),
            codes: Array.isArray(previo.metadata?.codes)
              ? previo.metadata.codes.map(String)
              : undefined,
          }
        : null;
      // «UNAS MÁS ECONÓMICAS» CON LA ÚNICA OPCIÓN YA EN PANTALLA (auditoría
      // 2-6 sep, familia D, conv 15143). El cliente ya tenía la única Falken
      // de su medida cotizada; pidió más baratas y recibió la misma lámina, la
      // misma cotización por segunda vez y los mapas otra vez. Si lo que hay
      // para mostrar ya lo vio TODO en este ciclo, no hay pieza que mandar:
      // se le dice que es la única y qué camino queda (otra medida
      // equivalente, otro tipo, o el asesor).
      const [ultimaPieza] = await sql<{ metadata: Record<string, unknown> | null }[]>`
        select metadata from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and metadata->>'piece'='options'
        order by created_at desc limit 1
      `;
      const yaVistos = new Set(
        (Array.isArray(ultimaPieza?.metadata?.codes) ? ultimaPieza.metadata.codes : []).map((c) => String(c).toLowerCase()),
      );
      const mismaVitrina = yaVistos.size > 0 && products.every((p) => yaVistos.has(p.code.toLowerCase()));
      // CONTESTÓ EL MENÚ: LA LÁMINA NO SE REENVÍA (auditoría 2-6 sep, familia
      // G, conv 14506): a «Equilibrio» el bot volvió a mandar la misma imagen y
      // el mismo aviso de equivalentes. Lo que toca es entregar la del escalón
      // y —si es exacta— cotizarla; si es equivalente, pedir su sí.
      const preferenciaContestada = respuestaDePreferencia(ctx.currentUserText);
      if (preferenciaContestada && mismaVitrina) {
        const escalonesPrevios = (ultimaPieza?.metadata?.escalones ?? null) as
          Record<string, { codigo?: string; nombre?: string; precio_con_iva?: number } | null> | null;
        const nivel = preferenciaContestada === "precio" ? "economica" : preferenciaContestada;
        // Si el cliente contestó la LISTA con precios, su número es la posición
        // (`opcionPorPosicion`, dueño único) y se confirma como «La opción N».
        const posicionDeLista = posicionElegida(ctx.currentUserText);
        const ultimoNuestro = posicionDeLista !== null ? await lastOutboundText(ctx.conversation.id) : null;
        const porLista = posicionDeLista !== null && esLaListaNumerada(ctx.mensajeCitado ?? ultimoNuestro)
          ? opcionPorPosicion({ ...(ultimaPieza?.metadata ?? {}), escalones: escalonesPrevios }, posicionDeLista)
          : null;
        const codigoDelEscalon = porLista?.codigo ?? escalonesPrevios?.[nivel]?.codigo ?? null;
        const elegida = (codigoDelEscalon && products.find((p) => p.code === codigoDelEscalon)) ?? null;
        if (elegida) {
          // Cómo se dice el precio de la elegida: la cuenta con Black Friday, el «c/u» sin ella.
          const precioElegido = elegida.minimumPriceWithTax
            ? precioDelProducto(politica.promocionDeTemporada, elegida, cantidadResuelta.cantidad, { negrita: true }).texto
            : null;
          const precio = precioElegido ? ` — ${precioElegido}` : "";
          const esEquivalente = permitidasOpciones.length > 0 && !medidaEstaPedida(elegida.sizeLabel, permitidasOpciones);
          const equivaleDeVerdad = porQueNoEquivale(permitidasOpciones, elegida, requisitosDelCliente) === null;
          const etiqueta = preferenciaContestada === "precio" ? "de costo" : preferenciaContestada === "premium" ? "premium" : "de equilibrio";
          if (esEquivalente) {
            const pregunta = preguntaDeEquivalente({ recomendacion: `${elegida.brand} ${elegida.design}`, medida: elegida.sizeLabel ?? null });
            return JSON.stringify({
              imagen_enviada: false,
              consentimiento_pendiente: true,
              recomendacion_entregada: false,
              mensaje_para_enviar: `La opción ${porLista ? `${posicionDeLista},` : `${etiqueta} es la`} *${elegida.brand} ${elegida.design}*${precio}, en *${elegida.sizeLabel}* ${equivaleDeVerdad ? "(equivalente de su aro)" : "(otra medida, no equivalente de la suya: el asesor le confirma si le calza)"}.\n---\n${pregunta}`,
              regla: "Responde usando exactamente mensaje_para_enviar. Es una EQUIVALENTE: NO llames generar_cotizacion hasta que conteste que sí a esa pregunta. NO reenvíes la lámina.",
            });
          }
          ctx.recomendacionEntregada = true;
          return JSON.stringify({
            imagen_enviada: false,
            recomendacion_entregada: true,
            recomendacion: `${elegida.brand} ${elegida.design}`,
            codigo: elegida.code,
            mensaje_para_enviar: porLista
              ? confirmacionDeLaOpcion(posicionDeLista!, `${elegida.brand} ${elegida.design}`, precioElegido)
              : `La opción ${etiqueta} es la *${elegida.brand} ${elegida.design}*${precio}.`,
            regla: `El cliente contestó el menú: la lámina ya la tiene y NO se reenvía. Llama generar_cotizacion AHORA MISMO con code ${elegida.code} y 4 llantas (o la cantidad que haya dicho); el texto de arriba va antes de la cotización.`,
          });
        }
      }
      if (pideAlternativaMasBarata(ctx.currentUserText)) {
        if (mismaVitrina) {
          const unica = products[0];
          const precio = unica.minimumPriceWithTax
            ? ` — ${precioDelProducto(politica.promocionDeTemporada, unica, cantidadResuelta.cantidad, { negrita: true }).texto}`
            : "";
          return JSON.stringify({
            imagen_enviada: false,
            recomendacion_entregada: false,
            mensaje_para_enviar:
              products.length === 1
                ? `En *${unica.sizeLabel ?? "su medida"}* la *${unica.brand} ${unica.design}*${precio} es la única que tengo disponible: no hay una más económica en esa medida.\n---\nSi quiere, reviso una medida equivalente de su aro o le pido al asesor que confirme si llega otra opción. ¿Cuál prefiere?`
                : `Las opciones que le mostré son todas las que tengo en *${unica.sizeLabel ?? "su medida"}*; la más económica de ellas es la *${unica.brand} ${unica.design}*${precio}.\n---\nSi quiere, reviso una medida equivalente de su aro. ¿Le sirve?`,
            regla: "Responde usando exactamente mensaje_para_enviar. NO llames generar_cotizacion: el cliente pidió algo más barato y no lo hay; no se le vuelve a cotizar lo mismo.",
          });
        }
      }
      // UNA PREGUNTA NO REENVÍA LA LÁMINA (conv 3, 7-sep, 11:43): «¿y con qué
      // más viene la llanta?» + «¿tienen teléfono?» volvieron a mandar las
      // mismas tres opciones. Si todo lo que hay para mostrar ya está en
      // pantalla y el mensaje no pide ver opciones, se contesta lo preguntado.
      if (mismaVitrina && !preferenciaContestada && !pideVerOpciones(ctx.currentUserText ?? "")) {
        return JSON.stringify({
          imagen_enviada: false,
          recomendacion_entregada: false,
          regla: "La lámina con estas opciones YA está en pantalla y el cliente no pidió verla de nuevo: NO se reenvía. Contesta en una o dos líneas exactamente lo que preguntó (garantía, qué incluye, procedencia, teléfono, ubicación) sin repetir las opciones ni el menú de preferencia.",
        });
      }
      if (debeBloquearReenvio(previoNormalizado, sizeLabelActual, ctx.currentUserText, products.map((p) => p.code))) {
        const minutos = Math.max(1, Math.round(previoNormalizado!.minutos));
        return JSON.stringify({
          error: `Las opciones de ${sizeLabelActual ?? "esa medida"} acaban de salir en este mismo turno (hace ${minutos} min): no las mandes dos veces. Si pidió precio o eligió un modelo, llama generar_cotizacion con ese modelo (4 unidades si no dijo cantidad). Si preguntó otra cosa, contéstala en una sola línea; la pieza ya lleva el detalle, no lo repitas en texto.`,
        });
      }

      // EL PRECIO DE LA PIEZA SE CONFIRMA CONTRA EL INTERBOT (16-ago).
      //
      // Interbot es la fuente del precio de venta real. Pero la pieza de
      // opciones dibujaba `item.minimumPriceWithTax`, que es el catálogo en
      // memoria, y a ese campo solo lo reescribe `applyInterbotPrices` durante
      // el barrido COMPLETO — que desde el 12-ago corre una vez por semana
      // (miércoles 15:00). O sea: si Depot cambiaba un precio un jueves, la
      // pieza enseñaba el viejo hasta el miércoles siguiente, mientras
      // `generar_cotizacion` —que sí pregunta en el momento— firmaba el nuevo.
      // El cliente veía un número en la imagen y otro en la cotización.
      //
      // Aquí se pregunta por las medidas que se están mostrando (una consulta
      // por medida, no el barrido de ~156) y se vuelca sobre los productos que
      // van a salir dibujados. Es la MISMA fuente y el MISMO momento que usa la
      // cotización, así que los dos números coinciden por construcción.
      const medidasAConfirmar = [...new Set(products.map((p) => p.sizeLabel).filter(Boolean))] as string[];
      await Promise.all(medidasAConfirmar.map((medida) => confirmarPrecioDeMedida(medida)));
      // Volver a poner el precio borraba de la pieza las promociones del panel
      // (24-nov): con `conPromociones` se montan otra vez encima, como en el catálogo.
      applyInterbotPrices(products, { conPromociones: true });
      // …y eso devolvía cada llanta a su precio de 1: el 4x3 del panel se perdía
      // en la lista escrita («$60,68 c/u · 4 = $242,72» con la cotización en
      // $182,05; simulador, 25-nov). La cantidad se vuelve a aplicar encima.
      products.splice(0, products.length, ...products.map((p) => productoParaCantidad(p, cantidadResuelta.cantidad)));

      // La recomendación tiene que ser una de las opciones mostradas. Si el
      // modelo apunta a otra cosa, se cae a la primera en vez de recomendar algo
      // que el cliente no está viendo.
      const recommended =
        products.find((product) => product.code === recomendado) ?? products[0];

      // Los escalones y la decisión de entregar la recomendación se calculan
      // ANTES de dibujar la pieza (12-sep): la plantilla día y noche destaca
      // la recomendada, y solo puede hacerlo si este turno la entrega. Son
      // funciones puras del texto del cliente y de las opciones: moverlas
      // aquí no cambia lo que el bot decide ni lo que contesta.
      // Los tres escalones DE LO QUE ESTÁ EN PANTALLA, para que la respuesta
      // a la pregunta de preferencia («la más barata», «la del medio», «la
      // mejor») se pueda entregar al siguiente turno sin volver a buscar.
      // Quedan también en la metadata del mensaje: es de ahí que los hechos
      // del agente (getAgentSalesFacts) los recuperan en el turno siguiente.
      // Black Friday: el juego de cada opción con las pares al −60 % (null si
      // la marca no entra o la promo está cerrada para este chat). La lámina,
      // la lista escrita y lo guardado para el guardián dicen esta misma cifra.
      const segundaDeOpcion = (p: { brand: string; minimumPriceWithTax: number; customerPriceWithTax: number }) =>
        segundaLlantaDe(politica.promocionDeTemporada, p.brand, cantidadResuelta.cantidad,
          { hoyConIva: p.minimumPriceWithTax, listaConIva: p.customerPriceWithTax });
      const escalones = escalonesDeOpciones(
        products.map((p) => ({
          codigo: p.code,
          nombre: `${p.brand} ${p.design}`,
          precio_con_iva: p.minimumPriceWithTax,
          ...(segundaDeOpcion(p) ? { segunda_llanta: segundaDeOpcion(p) } : {}),
          ...extrasDeLaOpcionGuardada(p), // Sprint 2: efectivo y promo que vio (solo Competimotor)
          // La medida de la tarjeta: con dos opciones del mismo nombre la lista
          // la escribe, y la re-armada desde la pieza tiene que decir lo mismo (chat 3640).
          ...(p.sizeLabel ? { medida: p.sizeLabel } : {}),
          // Las lonas viajan con la opción para poder contestarlas en un turno
          // POSTERIOR sin volver a buscar. Tres clientes las preguntaron en la
          // semana del 8 al 11-sep (convs 16974, 18294, 18880) y las tres veces
          // el bot dijo que no tenía el dato, teniéndolo en el nombre del
          // producto que estaba mostrando. Ver `domain/datosDelNegocio.ts`.
          lonas: lonasDelProducto(p.name) ?? undefined,
        })),
      );
      // La recomendación se entrega en este mismo turno cuando el cliente ya
      // pidió la cotización con todas sus letras, ya pidió que le recomienden,
      // ya contó PARA QUÉ la quiere (familia 2 del guardián: «¿necesita
      // recomendación?» con la recomendación ya preparada), o ya contestó la
      // pregunta de preferencia.
      //
      // PREGUNTAR EL PRECIO YA NO CUENTA (Manuel, 1-sep, conv 13615 «Favor
      // costo de las 235/60 R 18»): el turno mandaba opciones Y cotización a la
      // vez, sin dejar al cliente elegir. El precio lo responde la propia pieza
      // de opciones (trae los precios de las tres); el flujo es opciones →
      // el cliente elige escalón → recién ahí la cotización.
      const preferencia = respuestaDePreferencia(ctx.currentUserText);
      const dijoSuUso = [ctx.currentUserText, ...inbound.map((m) => m.content)].some((texto) =>
        describeUso(texto ?? ""),
      );
      // PEDIR RECOMENDACIÓN O CONTAR EL USO TAMPOCO CUENTAN (Manuel, 1-sep, conv
      // 13862 «Suzuki SZ 2016, ¿qué llantas me recomienda?»): el turno mandaba
      // opciones Y cotización. Ahora son dos decisiones distintas: el texto
      // ENTREGA la recomendación (el cliente la pidió, no se le repregunta),
      // pero la cotización solo la AUTORIZA pedirla con todas sus letras o
      // contestar el menú de preferencia. Y nunca con la medida sin confirmar.
      // UNA SOLA OPCIÓN + PRECIO YA PEDIDO SÍ AUTORIZA (conv +593 99 842 8277,
      // 25 y 27-sep): sin menú posible, «¿se la cotizo?» es pedir permiso por
      // lo que el cliente ya pidió. Una sola decisión: domain/cotizarLaUnica.ts.
      // «QUÉ MÁS TIENE» CON UNA SOLA NUEVA NO ES «LA ÚNICA» (simulador, 18-nov,
      // 215/65R16): el cliente ya vio otras y está mirando, no eligió. Cotizarla
      // de una por el «cuánto cuestan» del primer mensaje le firmaba una llanta
      // que nunca pidió. Se le muestra y se le pregunta.
      const codigosDistintos = [...new Set(
        Object.values(escalones).map((e) => e?.codigo).filter(Boolean),
      )] as string[];
      const laUnica = codigosDistintos.length === 1
        ? products.find((p) => p.code === codigosDistintos[0])
        : undefined;
      const unicaConPrecioPedido = porMarca?.modo !== "mas" && cotizarLaUnicaDeUnaVez({
        opcionesDistintas: codigosDistintos.length,
        textosDelCliente: [ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)],
        medidaSinConfirmar: Boolean(ctx.medidaSinConfirmar),
        opcion: laUnica
          ? { codigo: laUnica.code, marca: laUnica.brand, diseno: laUnica.design, medida: laUnica.sizeLabel }
          : null,
      });
      // EL PEDIDO YA NOMBRA UNA DE LAS OPCIONES, CON CANTIDAD (CM18, simulador
      // Competimotor): «4 llantas 265 65 17 winrun maxclaw at» con la A/T y la
      // R/T en pantalla. Elegir es pedir: se cotiza la nombrada. Misma fuente
      // que «la única»: domain/cotizarLaUnica.ts.
      const codigoNombrado = porMarca?.modo !== "mas" && preferencia === null
        ? laNombradaConCantidad({
          opciones: products.map((p) => ({ codigo: p.code, marca: p.brand, diseno: p.design, medida: p.sizeLabel })),
          textosDelCliente: [ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)],
          medidaSinConfirmar: Boolean(ctx.medidaSinConfirmar),
        })
        : null;
      const porNombre = codigoNombrado ? products.find((p) => p.code === codigoNombrado) : undefined;
      const entregarRecomendacion =
        pidioCotizacionExplicita(ctx.currentUserText) ||
        pideRecomendacion(ctx.currentUserText) ||
        dijoSuUso ||
        preferencia !== null ||
        unicaConPrecioPedido ||
        Boolean(porNombre);
      const autorizaCotizar =
        !ctx.medidaSinConfirmar &&
        (pidioCotizacionExplicita(ctx.currentUserText) || preferencia !== null || unicaConPrecioPedido || Boolean(porNombre));
      // Si contestó la preferencia, la recomendada ES la de ese escalón — no
      // la que eligió el modelo: «la más barata» no admite otra respuesta.
      const porPreferencia = preferencia
        ? products.find((p) => p.code === escalones[preferencia === "precio" ? "economica" : preferencia]?.codigo)
        : undefined;
      const entregada = porPreferencia ?? porNombre ?? recommended;
      // Pieza visual del catálogo (agrupada por marca). Si falla, el texto
      // sigue siendo la respuesta — el cliente nunca se queda sin opciones.
      //
      // El rótulo solo se pone cuando las tres SON de la misma medida. Con un
      // grupo mezclado, «Opciones disponibles en 215/60R16» —la medida de la
      // primera— es sencillamente falso para las otras dos, y es lo que el
      // cliente del 5499 vio antes de que le firmaran otra medida.
      const sizeLabel = medidasMostradas.length === 1 ? sizeLabelActual : null;
      // Los beneficios vigentes van a la FRANJA de la pieza (P-07): la imagen
      // los dice resaltados y el texto ya no los repite cuando la imagen salió.
      // Con la cantidad resuelta (sin cantidad dicha = el juego): un beneficio
      // con mínimo de unidades —la alineación de Mundillantas, solo con 4— sin
      // ella nunca entraba a la franja de opciones.
      const beneficiosPieza = await applicableBenefitTexts({
        brands: products.map((product) => product.brand),
        quantity: cantidadResuelta.cantidad,
      });
      // UNA SOLA LLANTA Y LA COTIZACIÓN SALE EN ESTE TURNO = SIN LÁMINA (Competimotor,
      // chat de Tania, 7-dic-2026: «185/65R14» tras «Me gustaría cotizar» y le
      // llegaron la lámina de UNA opción y, 6 s después, la cotización: la misma
      // foto dos veces). Sin nada que elegir, la lámina no aporta: va solo la
      // cotización. Con una equivalente (otra medida) la lámina sigue, porque
      // ahí el cliente tiene que decir que sí antes de cotizar.
      const sinLaminaPorUnica = Boolean(
        unicaConPrecioPedido && autorizaCotizar && laUnica && entregada.code === laUnica.code
          && !fueraDeMedida.some((p) => p.code === laUnica.code),
      );
      const visual: { ok: boolean; providerId?: string; png?: Buffer; error?: string } = sinLaminaPorUnica
        ? { ok: true }
        : await sendVisual(
        ctx.conversation.id,
        ctx.customerPhone,
        async () =>
          renderOptionsImage({
            dateLabel: dateLabel(),
            identidad: await identidadDelChat(ctx.conversation.id),
            sizeLabel,
            // Con esto cada tarjeta sale marcada: verde MEDIDA EXACTA, o el
            // sello de equivalente. Es la medida que el cliente PIDIÓ, y solo
            // esa. `permitidasOpciones` incluye a propósito la medida de
            // trabajo de la ficha —así se registra que aceptó una
            // equivalencia—, pero esa misma ficha también se llena con lo que
            // el bot DEDUJO del vehículo o del aro, y sellar «MEDIDA EXACTA»
            // sobre una deducción afirma algo que el cliente nunca dijo.
            // Conv 18821, 10-sep: la 215/75R15 deducida salió en verde y sobre
            // esa lámina se firmó una cotización de $726.83 por una llanta
            // cuatro pulgadas más chica que la pedida. Sin medida del cliente
            // no se marca nada: el poster sabe callarse con null.
            medidaPedida: medidaParaElSello(
              [ctx.currentUserText, ...mensajesDeLaVisitaActual(inbound).map((m) => m.content)],
              medidaDeLaConversacion?.tire_size,
            ),
            benefits: beneficiosPieza,
            // Solo la plantilla día y noche los usa: la cantidad del juego, y
            // la recomendada destacada únicamente si este turno la entrega —si
            // queda guardada para cuando la pida, la imagen no se adelanta.
            // La cantidad RESUELTA, la misma de la lista escrita: con Black
            // Friday el total del juego depende de ella y no pueden diferir.
            cantidad: cantidadResuelta.cantidad,
            codigoRecomendado: entregarRecomendacion ? entregada.code : null,
            ...(await getPiecesConfig()),
            brandProfiles: await brandProfilesForRender(),
            // MISMO ORDEN QUE LA LISTA ESCRITA (17-nov): de menor a mayor precio,
            // con el mismo orden estable que `armarLista`. Antes la lámina iba
            // por su lado y «la 1» del texto era la última tarjeta de la imagen.
            products: await Promise.all(ordenDeLaLista(products).map((product) => toRenderLine(product))),
          }),
        `Opciones disponibles${sizeLabel ? ` en ${sizeLabel}` : ""} 🏁`,
        `Opciones-${business.name.replace(/\s/g, "")}.png`,
        "opciones",
      );
      const resumenProductos = products.map((p) => `${p.brand} ${p.design}`).join(" · ");
      await appendMessage(
        ctx.conversation.id,
        "assistant",
        sinLaminaPorUnica
          ? `Sin lámina de opciones: hay una sola llanta (${resumenProductos}) y va directo la cotización`
          : visual.ok
          ? `Opciones enviadas: ${resumenProductos}`
          : `Imagen de opciones NO enviada (${resumenProductos})`,
        visual.providerId,
        {
          // Nota interna: el cliente no recibió nada aquí; los hechos de la
          // pieza (códigos, escalones) se guardan igual para los candados.
          type: sinLaminaPorUnica ? "note" : "image",
          authorKind: "bot",
          status: visual.ok ? "sent" : "failed",
          // sizeLabel queda en metadata para que el candado anti-reenvío pueda
          // comparar medidas sin tener que parsear el texto del caption.
          // `products.map(...)` y no `codes` (16-ago). El candado anti-reenvío
          // compara lo guardado aquí contra `products.map((p) => p.code)` del
          // turno siguiente, y `debeBloquearReenvio` se DESACTIVA en cuanto los
          // dos conjuntos difieren. Guardar los códigos crudos del modelo —hasta
          // 6, sin filtrar por catálogo ni por tipo, sin capar a 3— hacía que
          // casi nunca coincidieran: el candado se apagaba solo y la pieza de
          // opciones volvía a salir. Lo que hay que comparar son las tarjetas
          // que el cliente tiene en pantalla.
          // `equivalentes` es el HECHO de que el bot le dijo con todas las letras
          // «en su medida no me queda, estas son equivalentes». Sin él, esa
          // declaración vivía un solo turno: el cliente aceptaba («me gusta la
          // Falken», «ok») y la cotización de la equivalente se bloqueaba por
          // ser «otra medida», porque nadie había anotado que él ya la aceptó.
          // Eso es la mitad del caso 4732 —«nunca le mandó la cotización»— y
          // por qué esto se guarda en vez de confiar en el historial.
          metadata: {
            piece: "options",
            codes: products.map((p) => p.code),
            sizeLabel,
            escalones,
            // LA LISTA EN EL ORDEN QUE EL CLIENTE VIO, siempre (no solo con más de
            // 3): con tres opciones las posiciones se rearmaban desde los escalones y,
            // con dos precios empatados, «la 2» era otra llanta (chat 3246,
            // `domain/listaMostrada.ts`). Misma entrada que `listaEscrita`.
            ...metadataDeLaListaMostrada(products, (p) => ({
              ...(segundaDeOpcion(p) ? { segunda_llanta: segundaDeOpcion(p) } : {}),
              ...extrasDeLaOpcionGuardada(p), // Sprint 2
            })),
            ...(porMarca ? { seleccion: porMarca.modo } : {}),
            // Con cuántas llantas se calcularon los totales de la lista escrita:
            // los seguimientos y el guardián la reconstruyen desde aquí.
            cantidad: cantidadResuelta.cantidad,
            // LOS PRECIOS QUE EL CLIENTE TIENE A LA VISTA, como hecho (familia 3,
            // 19-oct): la traba del guardián los lee de aquí para no tirar una
            // corrección que solo repite lo que dice la lámina (chat 27418).
            preciosMostrados: products
              .flatMap((p) => {
                const bf = segundaDeOpcion(p);
                return bf ? [bf.precioNormalConIva, bf.precioConIva, bf.totalConIva, bf.ahorroConIva] : [p.minimumPriceWithTax];
              })
              .filter((precio): precio is number => Number.isFinite(precio) && precio > 0),
            // La recomendada y su porqué, para que la ruta directa pueda
            // volver a entregar la pieza cuando el cliente pida criterio
            // (services/recomendarConLaPieza.ts, 1-sep).
            recomendado: recommended.code,
            motivo: motivo.trim().replace(/\.$/, ""),
            // Solo las que EQUIVALEN quedan anotadas: lo anotado se vuelve
            // cotizable en `medidasDelPedido`, y una de otro aro o fuera del 3 %
            // no se firma por haber salido en la lámina.
            ...(avisoDeMedida.productosEquivalentes.length
              ? { equivalentes: medidasDeProductos(avisoDeMedida.productosEquivalentes) }
              : {}),
            ...(visual.error ? { renderError: visual.error } : {}),
          },
        },
      );
      // La imagen es la pieza principal: sin ella el cliente recibe solo el
      // texto largo, que es justo lo que el cliente pidió evitar. Antes esto
      // fallaba en silencio; ahora queda alerta y el asesor puede reaccionar.
      if (!visual.ok) {
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "send_error",
          priority: "high",
          summary: `No se pudo enviar la imagen de opciones (${products.length} productos)`,
          exactReason: visual.error ?? "Motivo desconocido",
          suggestedAction:
            "El cliente recibió las opciones solo en texto. Revisar el error y reenviar la pieza si hace falta.",
          dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:options_image_error:${codes.join(",")}`,
        });
      }
      await logQuoteArtifact({
        conversationId: ctx.conversation.id,
        kind: "options",
        products: products.map((product) => ({
          id: product.id,
          code: product.code,
          brand: product.brand,
          design: product.design,
          size: product.sizeLabel,
        })),
      });
      // La imagen es el mensaje: si salió, el texto no la presenta ni la
      // resume — y el INCLUYE tampoco va en texto, porque la franja de la
      // pieza ya lo dice resaltado (P-07, reunión 25-ago: «se manda dos
      // veces»). El texto solo lo lleva si la imagen falló (nadie se queda
      // sin la info) o si el cliente preguntó expresamente qué incluye.
      // El cliente preguntó por una marca puntual y la pieza no la trae: se le
      // dice ANTES de las opciones, con los datos de esta misma búsqueda.
      // T115 conv 11274 (ancla H08), 30-ago: pidió Falken 255/70R16, recibió
      // KENDA y WINRUN, y ningún texto le dijo si había Falken o no — el
      // mensaje sale de esta plantilla, así que el aviso tiene que nacer aquí.
      const marcaPedida = marcaPreguntada(ctx.currentUserText ?? "");
      const avisoMarcaCliente =
        marcaPedida && !products.some((p) => esDeLaMarcaPedida(p.brand, marcaPedida))
          ? politica.nuncaDecirNoHay ? lineaDeMarcaPedida(marcaPedida, medidaUnica?.sizeLabel) : `De *${marcaPedida}* no tengo disponibilidad en esta medida por ahora; estas son las alternativas que sí le puedo entregar:`
          : null;
      const clientePidioIncluye = requestsBenefitsAgain(ctx.currentUserText);
      // El INCLUYE escrito ya NO va con las opciones (auditoría 9-dic-2026, Santo
      // Domingo: el bloque de 5 viñetas llevaba el texto de la lámina a 582 letras
      // y con más de 700 cotizaba el 13 %). Va una vez con la cotización
      // (`generar_cotizacion`), o aquí solo si la imagen falló o el cliente lo pidió.
      const beneficios = debeLlevarIncluyeEnTexto(visual.ok, clientePidioIncluye)
        ? await buildBenefitsBlockOnce(
            ctx.conversation.id,
            ctx.conversation.current_cycle,
            { brands: products.map((product) => product.brand), quantity: cantidadResuelta.cantidad },
            clientePidioIncluye,
          )
        : null;
      const recomendacion = `${entregada.brand} ${entregada.design}`;
      // LA EQUIVALENTE NO SE COTIZA SIN SU SÍ, Y SU SÍ SE PIDE CON UNA PREGUNTA
      // (conv 13635, 1-sep). Cuando la recomendada es de OTRA medida que la
      // pedida, el turno la entrega y cierra con «¿Le cotizo la X en MEDIDA?»
      // en su propio mensaje; la cotización sale en el turno del «ok». Antes
      // salía «…la opción recomendada es WINRUN R330 en 205/55R16, si acepta
      // esa equivalente.» —sin pregunta—, el cliente dijo «Ok» y el bot no
      // supo a qué. Ver domain/equivalentePendiente.ts.
      const consentimientoPendiente =
        entregarRecomendacion && fueraDeMedida.some((p) => p.code === entregada.code);
      // El `motivo` lo escribió el modelo para SU recomendada. Si la
      // preferencia del cliente eligió OTRA llanta, ese motivo describe a la
      // equivocada y saldría verbatim en el cierre («la mejor duración» sobre
      // la más barata): el escalón elegido trae su propio porqué.
      const motivoDelEscalon: Record<string, string> = {
        precio: "es la de mejor precio de las tres",
        equilibrada: "es el punto medio entre precio y rendimiento",
        premium: "es la premium de las tres",
      };
      const motivoLimpio =
        porPreferencia && porPreferencia.code !== recommended.code
          ? motivoDelEscalon[preferencia!]
          : motivo.trim().replace(/\.$/, "");
      // La recomendación entregada AUTORIZA la cotización de este turno: el
      // cliente ya dio la señal (precio, recomendación, uso o menú) y la
      // política del corpus permite el juego de 4 como propuesta.
      if (autorizaCotizar && !consentimientoPendiente) ctx.recomendacionEntregada = true;
      // La lista escrita con precio: es el cierre cuando NO se entrega la
      // recomendación (antes era el menú «¿qué prioriza?»). Mismas cifras que la
      // lámina y que firmará la cotización; la cantidad es la del cliente o el
      // juego de 4 (`cantidadResuelta`, la misma que filtró lo vendible).
      const listaEscrita = armarLista(
        products.map((p) => ({
          nombre: `${p.brand} ${p.design}`,
          precio: p.minimumPriceWithTax ?? 0,
          codigo: p.code,
          segundaLlanta: segundaDeOpcion(p),
          efectivo: efectivoDeLaLlanta(p), promocion: promocionDeLaLlanta(p), // Sprint 2
          medida: p.sizeLabel ?? null, // separa dos opciones con el mismo nombre (chat 3640)
        })),
        cantidadResuelta.cantidad,
        // Con la regla por marca la lista lleva TODAS las de la lámina (hasta 6).
        porMarca ? reglaPorMarca!.porLamina : undefined,
      );
      const cierreDeOpciones = porMarca?.modo === "mas" && products.length === 1 && !entregarRecomendacion && !ctx.medidaSinConfirmar
        // «Qué más tiene» y queda UNA: no es «la única que tengo» (ya vio otras).
        ? `Además de las que ya le mostré, en *${products[0].sizeLabel ?? "su medida"}* me queda esta: *${products[0].brand} ${products[0].design}* — ${
            precioDelProducto(politica.promocionDeTemporada, products[0], cantidadResuelta.cantidad, { negrita: true }).texto
          }. ¿Se la cotizo? 😊`
        : buildCierreOpciones({
        lista: listaEscrita ? { lista: listaEscrita, cantidad: cantidadResuelta.cantidad } : null,
        incluye: null, // el INCLUYE va con la cotización, no dentro de la lista (auditoría 9-dic)
        entregarRecomendacion,
        ofrecerCotizar: entregarRecomendacion && !autorizaCotizar,
        pedirMedida: Boolean(ctx.medidaSinConfirmar),
        vehiculoDicho: Boolean(ctx.vehiculoEnFicha) || (ctx.toolTrace ?? []).some((t) => t.herramienta === "fitment_vehiculo"),
        medidasDeSuVehiculo: ctx.fraseDeSuVehiculo ?? null,
        vehiculoSinDato: (ctx.toolTrace ?? []).filter((t) => t.herramienta === "fitment_vehiculo").slice(-1)
          .some((t) => /"origen_opciones":"(?:muestra_del_stock|aro_del_cliente|medida_cercana)"/.test(t.resultado)),
        recomendacion,
        motivo: motivo.trim().replace(/\.$/, ""),
        precioConIva: entregada.minimumPriceWithTax ?? null,
        marca: entregada.brand,
        listaConIva: entregada.customerPriceWithTax,
        cantidad: cantidadResuelta.cantidad,
        // El cierre no puede prometer «la opción exacta para su medida» en
        // dos casos: cuando hay equivalentes en la pieza (guardián del
        // 26-ago) y cuando NO SABEMOS su medida —buscó por aro o por
        // vehículo—. El 27-ago (conv 3, «tiene at rin 16?») el menú salió
        // prometiendo «para su medida» sin que el cliente hubiera dado
        // ninguna, y el guardián lo corrigió llevándose el menú entero: el
        // turno terminó pidiéndole otra vez la medida en vez de avanzar.
        hayEquivalentes: fueraDeMedida.length > 0 || permitidasOpciones.length === 0,
        // El menú ofrece SOLO los escalones que la pieza trae: con dos
        // opciones el del medio queda vacío y ofrecerlo igual es prometer
        // algo que no se puede entregar (conv 3, 27-ago).
        // Tres escalones con EL MISMO código son una sola opción (conv
        // 5698, 1-sep: Winrun R380 ocupaba costo/equilibrio/premium y el
        // menú preguntó «¿qué prioriza?» sobre una lista de uno).
        escalonesDisponibles: (() => {
          const vistos = new Set<string>();
          return (["precio", "equilibrada", "premium"] as const).filter((k) => {
            const opcion = escalones[k === "precio" ? "economica" : k];
            if (!opcion?.codigo || vistos.has(opcion.codigo)) return false;
            vistos.add(opcion.codigo);
            return true;
          });
        })(),
        equivalentePendiente: consentimientoPendiente
          ? { medida: entregada.sizeLabel ?? null }
          : undefined,
      });
      const cierreTraePermisoDeCotizar = /Es la única que tengo|me queda esta:/.test(cierreDeOpciones) && /¿Se la cotizo\?/.test(cierreDeOpciones);
      // LA OFERTA QUE ESTE CIERRE HACE, DECLARADA (regla del 20-oct): se guarda
      // como hecho al enviar y el «sí» del turno siguiente la lee de ahí.
      const opcionesDistintasDeLaPieza = new Set(products.map((p) => p.code)).size;
      if (!ctx.medidaSinConfirmar && (!autorizaCotizar || consentimientoPendiente)) {
        if (entregarRecomendacion) {
          ctx.ofertaDelTurno = {
            tipo: "oferta_de_cotizar", clase: "una", codigo: entregada.code,
            ...(entregada.sizeLabel ? { medida: entregada.sizeLabel } : {}),
            // «La única» es la de SU medida: a esa, «Precio por favor» ya es el
            // sí (25-sep). Una equivalente de otra medida pide su sí explícito
            // (simulador, 20-oct, chat 27992: «Precio» firmó la 195/45R15).
            ...(opcionesDistintasDeLaPieza === 1 && !consentimientoPendiente ? { unica: true } : {}),
          };
        } else if (opcionesDistintasDeLaPieza >= 2) {
          ctx.ofertaDelTurno = { tipo: "oferta_de_cotizar", clase: "menu", opciones: Math.min(opcionesDistintasDeLaPieza, 3) };
        }
      }
      return JSON.stringify({
        imagen_enviada: visual.ok,
        // Va primero a propósito: la huella que lee el guardián recorta el
        // resultado a 500 caracteres y `aviso_medida` es largo.
        consentimiento_pendiente: consentimientoPendiente,
        recomendacion_entregada: autorizaCotizar && !consentimientoPendiente,
        // UNA SOLA OPCIÓN CON EL PRECIO YA PEDIDO: el texto dice que es la única
        // y la cotización sale en este turno. El guardián tiene que saberlo para
        // no agregarle un «¿se la cotizo?» ni tratar la cotización como promesa
        // vacía. Va junto a `recomendacion_entregada`, dentro de la huella de 500.
        unica_cotizada_directo: unicaConPrecioPedido && autorizaCotizar && !consentimientoPendiente,
        // El menú se salió del uso declarado (el texto completo va en `aviso`).
        // Booleano y al principio: la huella del guardián corta a 500 caracteres.
        ...(porUso.avisoTipo ? { aviso_tipo: true } : {}),
        // La lámina mezcla medidas del mismo aro y el texto lo avisa (auditoría
        // 9-nov, 39897 y 39787: el Guardián mini borraba el aviso). Booleano y
        // al principio por lo mismo: la huella corta a 500 caracteres.
        ...(avisoMedidaCliente && avisoMedidaCliente === avisoSinMedidaPedida ? { aviso_medidas: true } : {}),
        // UNA SOLA OPCIÓN: el cierre es «¿Se la cotizo?» y el guardián tiene que
        // saberlo para no quitarla. El hecho se buscaba con un regex sobre
        // `mensaje_para_enviar`, que va al final y no entra en los 500
        // caracteres de la huella: nunca disparó (conv 19710, 14-sep: el
        // revisor cambió la pregunta, el «Sí por favor» no autorizó nada y el
        // cliente se quedó sin cotización).
        unica_opcion: cierreTraePermisoDeCotizar,
        // La recomendación se entregó SIN autorización (pidió recomendación o
        // contó su uso, no eligió ni pidió cotizar): el cierre ofrece cotizar a
        // propósito. Producción 19–21 sep (convs 21484, 21536, 21826): el
        // guardián lo reescribía como pregunta_de_mas.
        recomendacion_ofrecida: entregarRecomendacion && !autorizaCotizar && !consentimientoPendiente,
        ...(avisoTipo ? { aviso: avisoTipo } : {}),
        // «Premium» en el menú es la de MAYOR PRECIO de las que están en
        // pantalla (así responde «la más cara»); el nivel de marca real viaja
        // aparte para que nadie llame premium a una Kenda intermedia que salió
        // más cara que una Falken (KR608 sobre Falken, semana del 21-sep).
        ...(() => {
          if (porMarca && products.length >= 2) {
            // Regla por marca: el conjunto lo eligió la marca; el escalón solo
            // nombra la más cara, las del medio y la más barata de la pantalla.
            const delConjunto = escalonesDelConjunto(products);
            return {
              nota_de_niveles:
                "Estas opciones las eligió el sistema por MARCA (las de la casa y la de mayor inventario), no por precio. Escalón dentro de lo que está en pantalla: "
                + products.map((p) => `${p.code}=${delConjunto.get(p.code)}`).join(", ")
                + ". Premium es solo la de mayor precio: PROHIBIDO decir que una marca es de más calidad que otra por su escalón.",
            };
          }
          if (politica.escalonPorPrecio) {
            // Sin escalera de marcas: el escalón ES el precio dentro de lo que
            // está en pantalla, y así se lo decimos al modelo (R-17).
            const porPrecio = escalonesPorPrecio(products);
            if (products.length < 2) return {};
            return {
              nota_de_niveles:
                "Los escalones de estas opciones salen del PRECIO dentro de lo que está en pantalla (sus marcas no tienen escalera): "
                + products.map((p) => `${p.code}=${ESCALONES_POR_PRECIO[porPrecio.get(p) ?? 1]}`).join(", ")
                + ". Premium es solo la de mayor precio: PROHIBIDO decir que una marca es de más calidad que otra por su escalón.",
            };
          }
          const niveles = products.map((p) => ({ codigo: p.code, nivel: etiquetaEscalon(p.brand, p.design), orden: escalonDe(p), precio: p.minimumPriceWithTax }));
          const masCara = niveles.reduce((a, b) => (b.precio > a.precio ? b : a), niveles[0]);
          const invertido = niveles.some((a) => niveles.some((b) => a.orden < b.orden && a.precio < b.precio));
          if (!masCara || (masCara.nivel === "premium" && !invertido)) return {};
          return {
            nota_de_niveles:
              "El «premium» del menú es solo la de mayor precio en pantalla. Nivel real de marca de cada opción: "
              + niveles.map((n) => `${n.codigo}=${n.nivel}`).join(", ")
              + ". PROHIBIDO llamar premium, de máxima calidad o la mejor marca a una que no sea nivel premium.",
          };
        })(),
        ...(avisoMedida ? { aviso_medida: avisoMedida } : {}),
        medidas_mostradas: medidasMostradas,
        recomendacion,
        motivo_recomendacion: motivoLimpio,
        escalones,
        mensaje_para_enviar: composeBlocks(
          (await soloLaFoto(visual.ok))
            ? null
            : buildCustomerOptionsMessageDetallado(products, nombre_cliente),
          avisoMarcaCliente,
          avisoMedidaCliente,
          // El aviso de tipo va HORNEADO: el modelo lo omitía y el guardián
          // tenía que agregarlo (una pasada más de IA por turno).
          porUso.avisoAlCliente,
          // Solo si la imagen falló o el cliente preguntó qué incluye (ver `beneficios`).
          beneficios,
          cierreDeOpciones,
        ),
        regla: [
          "Responde usando exactamente mensaje_para_enviar, con sus separadores '---' intactos. No sumes alternativas ni repitas en texto lo que ya muestra la imagen.",
          consentimientoPendiente
            ? "La recomendada es una EQUIVALENTE (otra medida que la pedida): el texto ya la entrega y ya cierra, en su propio mensaje, con la pregunta de consentimiento «¿Le cotizo la … en …?». NO llames generar_cotizacion en este turno —falta su sí a la otra medida— y NO agregues otra pregunta, ni «si acepta esa equivalente», ni «¿quiere que le envíe esa opción?»: la pregunta ya está y es la única. Cuando conteste «ok», «sí» o «dale», ESE turno cotiza esa llanta."
            : ctx.medidaSinConfirmar
            ? "LA MEDIDA DE ESTAS OPCIONES NO LA CONFIRMÓ EL CLIENTE (salió del vehículo o del aro): el texto ya cierra pidiendo la medida escrita o la foto. PROHIBIDO llamar generar_cotizacion en este turno y PROHIBIDO ofrecer el menú de preferencia. Cuando el cliente mande la medida, búscala con buscar_llanta y cotiza."
            : autorizaCotizar
            ? "El cliente YA pidió la cotización o contestó su preferencia: el texto le entrega la recomendación y AHORA MISMO, EN ESTE MISMO TURNO, llamas generar_cotizacion por `recomendacion` con 4 llantas (o la cantidad que el cliente haya dicho). PROHIBIDO preguntarle si la quiere y PROHIBIDO terminar el turno sin la cotización: ya te dio la señal."
            : entregarRecomendacion
            ? "El cliente pidió recomendación o contó su uso: el texto ya le entrega la recomendación y le ofrece cotizarla. NO llames generar_cotizacion todavía: la cotización sale cuando el cliente diga que sí, la pida, dé cantidad o elija del menú."
            : listaEscrita && listaEscrita.length > MAX_NUMERADA
            ? `NO adelantes la recomendación en este turno: el texto ya trae cada opción con su precio escrito (con viñetas, sin número) y cierra con «${preguntaDeLaLista(listaEscrita.length)}». PROHIBIDO preguntarle qué prioriza y PROHIBIDO numerarlas. Si el cliente nombra una marca o un modelo de la lista, o dice «la más barata» / «la más cara», llama generar_cotizacion en ese mismo turno con el código de ESA opción y 4 llantas (o la cantidad que haya dicho). Si pide más opciones, otra marca o algo más barato, llama buscar_llanta y preparar_opciones otra vez: salen las que no vio. Si responde un sí genérico, dile en UNA frase que irías por \`recomendacion\` porque \`motivo_recomendacion\`.`
            : `NO adelantes la recomendación en este turno: el texto ya trae cada opción con su precio escrito y cierra con «${politica.ventaConDosPrecios ? preguntaDeLaLista(Math.min(listaEscrita?.length ?? 3, 3)) : "¿Le cotizo la 1, la 2 o la 3?"}» (1 = la más barata / Costo, 2 = Equilibrio, 3 = Premium; con dos opciones, 1 = la más barata y 2 = la premium). PROHIBIDO preguntarle qué prioriza. Si el cliente responde «1», «2», «3», «costo», «equilibrio», «premium» (o «la más barata», «la del medio», «la mejor»), entrega la opción de ESE escalón de \`escalones\` — nombre y precio con IVA — y en ese mismo turno llama generar_cotizacion con su código y 4 llantas: contestar el menú ES pedir la cotización, no se ofrece ni se pide permiso. Si responde un sí genérico, dile en UNA frase que irías por \`recomendacion\` porque \`motivo_recomendacion\`.`,
          // La única excepción a «no agregues texto»: avisar que la medida no
          // es la suya. Callarlo es lo que terminó en una cotización firmada
          // por otra medida (5499).
          avisoMedida ? `EXCEPCIÓN OBLIGATORIA: ${avisoMedida}` : null,
        ].filter(Boolean).join(" "),
      });
    },
  });

  const enviarComparacion = defineTool({
    name: "enviar_comparacion",
    description:
      "Genera y envía un PDF comparativo de 2–3 llantas distintas. Úsala cuando el cliente esté dudando explícitamente entre modelos concretos. La comparación es por unidad y nunca suma las opciones como una compra.",
    schema: z.object({
      codes: z.array(z.string().min(1)).min(2).max(3),
    }),
    run: async ({ codes }) => {
      await ensureCatalogReady();
      const products = codes.map((code) => findByCode(code));
      if (products.some((product) => !product)) {
        return JSON.stringify({ error: "Uno de los códigos ya no existe; vuelve a buscar" });
      }
      const selected = products.filter(
        (product): product is NonNullable<typeof product> => Boolean(product),
      );
      if (new Set(selected.map((product) => product.id)).size !== selected.length) {
        return JSON.stringify({ error: "La comparación exige modelos distintos" });
      }
      // Pieza visual primero (lo que pidió el cliente); el PDF queda de respaldo.
      const imageName = `Comparativa-${business.name.replace(/\s/g, "")}.png`;
      const visual = await sendVisual(
        ctx.conversation.id,
        ctx.customerPhone,
        async () =>
          renderCompareImage({
            dateLabel: dateLabel(),
            identidad: await identidadDelChat(ctx.conversation.id),
            sizeLabel: selected[0]?.sizeLabel ?? null,
            ...(await getPiecesConfig()),
            brandProfiles: await brandProfilesForRender(),
            products: await Promise.all(selected.map((product) => toRenderLine(product))),
          }),
        "Comparativa para que elijas con calma 🏁",
        imageName,
        "comparativa",
      );
      let filename = imageName;
      let providerId = visual.providerId;
      let respaldoError: string | undefined;
      if (!visual.ok) {
        // El PDF de respaldo también puede fallar. Si lanzaba aquí, la tool
        // reventaba y el cliente se quedaba sin comparativa Y sin respuesta.
        try {
          const pdf = await renderComparisonPdf(selected);
          filename = `Comparativa-${business.name.replace(/\s/g, "")}.pdf`;
          providerId = await sendPdf(
            ctx.conversation.id,
            ctx.customerPhone,
            pdf,
            filename,
            "Comparativa de llantas por unidad 📄",
          );
        } catch (err) {
          respaldoError = err instanceof Error ? err.message : String(err);
          console.error("❌ PDF de respaldo de la comparativa falló:", err);
        }
      }
      const entregada = visual.ok || !respaldoError;
      await appendMessage(
        ctx.conversation.id,
        "assistant",
        entregada
          ? `Comparativa enviada: ${selected.map((product) => `${product.brand} ${product.design}`).join(" · ")}`
          : `Comparativa NO entregada: ${selected.map((product) => `${product.brand} ${product.design}`).join(" · ")}`,
        providerId,
        {
          type: visual.ok ? "image" : "pdf",
          authorKind: "bot",
          status: entregada ? "sent" : "failed",
          metadata: {
            piece: "comparison",
            filename,
            codes,
            ...(visual.error ? { renderError: visual.error } : {}),
            ...(respaldoError ? { pdfError: respaldoError } : {}),
          },
        },
      );
      if (!entregada) {
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "send_error",
          priority: "critical",
          summary: "No se pudo enviar la comparativa (ni imagen ni PDF)",
          exactReason: `Imagen: ${visual.error ?? "desconocido"}. PDF: ${respaldoError}`,
          suggestedAction: "El cliente quedó sin la comparativa. Revisar el error y contactarlo desde el ticket.",
          dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:comparison_send_error:${codes.join(",")}`,
        });
      }
      await logQuoteArtifact({
        conversationId: ctx.conversation.id,
        kind: "comparison",
        products: selected.map((product) => ({
          id: product.id,
          code: product.code,
          brand: product.brand,
          design: product.design,
          size: product.sizeLabel,
        })),
        filename,
        providerId,
      });
      const comparisonText = composeBlocks(
        (await soloLaFoto(visual.ok))
          ? buildComparisonCaption(selected)
          : buildComparisonMessageDetallado(selected),
        buildTechnicalGuidance(selected, ctx.currentUserText),
        "¿Para qué la usa más: ciudad y carretera, o también caminos mixtos e irregulares?",
      );
      return JSON.stringify({
        enviada: true,
        modelos: selected.map((product) => `${product.brand} ${product.design}`),
        mensaje_para_enviar: comparisonText,
        perfiles_tecnicos: selected.map((product) => ({
          modelo: `${product.brand} ${product.design}`,
          perfil: getTirePatternProfile(product.brand, product.design),
        })),
        regla:
          "Responde con mensaje_para_enviar sin saludo y, si preguntó por uso, agrega solo conclusiones respaldadas por perfiles_tecnicos. El PDF ya fue enviado. NO generes cotización.",
      });
    },
  });

  const generarCotizacion = defineTool({
    name: "generar_cotizacion",
    description:
      "Genera la cotización y se la envía al cliente por WhatsApp automáticamente. Úsala en cuanto modelo y cantidad estén confirmados, incluso si la cantidad apareció en un mensaje anterior. No pidas una confirmación adicional: cotiza y después pregunta si está bien. Devuelve los totales con IVA para que los menciones en el chat.",
    schema: z.object({
      items: z
        .array(
          z.object({
            code: z.string().describe("Código del producto tal como lo devolvió buscar_llanta"),
            // Sin tope duro desde el 27-ago. El de 8 no era una regla del
            // negocio escrita en ningún lado: era un límite del esquema que
            // nadie le había contado al modelo, y con «quiero 20 llantas» el
            // bot se quedó sin poder cotizar y sin qué decir. Ahora más de
            // `TOPE_SIN_CONFIRMAR` se CONFIRMA con el cliente y después se
            // cotiza. Ver `domain/cantidadGrande.ts`.
            cantidad: z.number().int().min(1).max(500),
          }),
        )
        .min(1)
        .max(4)
        .describe("Una sola llanta ya elegida; las alternativas se comparan antes. SOLO si el cliente pidió varias medidas en el mismo pedido («2 de 205/55R16 y 2 de 265/70R16»), un item por medida: sale una sola proforma"),
      // Opcional A PROPÓSITO (caso Eulalia, 19-ago): siendo obligatorio, el
      // modelo se inventó «¿la cotizo a su nombre o como cliente final?» para
      // llenarlo — tres turnos y 1 h 48 min entre el «¿se la cotizo?» y la
      // cotización. El nombre ya viene gratis del perfil de WhatsApp.
      nombre_cliente: z
        .string()
        .nullable()
        .optional()
        .describe(
          "Nombre del cliente SOLO si él lo dijo en la conversación. Si no, mándalo null: se usa el del perfil de WhatsApp. PROHIBIDO preguntar el nombre, «¿a nombre de quién?» o «¿cliente final?» para cotizar.",
        ),
      incluir_pdf: z
        .boolean()
        .optional()
        .describe("true SOLO si el cliente pidió explícitamente el PDF/documento"),
    }),
    run: async ({ items, nombre_cliente: nombreDicho, incluir_pdf = false }) => {
      const nombre_cliente = nombreDicho?.trim() || ctx.customerName || "Cliente";
      // UN PEDIDO DE VARIAS MEDIDAS ES UNA SOLA PROFORMA (24-dic-2026). Tiene sus
      // propios candados: solo las medidas y cantidades que el cliente escribió.
      if (items.length > 1) {
        const { cotizarVarias } = await import("../services/variasMedidas.js");
        return cotizarVarias(ctx, items, nombre_cliente, {
          enviarImagen: (render, caption, filename, que) =>
            sendVisual(ctx.conversation.id, ctx.customerPhone, render, caption, filename, que),
          enviarPdf: (pdf, filename, caption) => sendPdf(ctx.conversation.id, ctx.customerPhone, pdf, filename, caption),
          identidad: await identidadDelChat(ctx.conversation.id),
          fecha: dateLabel(),
        }, incluir_pdf);
      }
      // «2» después del menú de preferencia es el ESCALÓN, no la cantidad.
      // Visto en vivo el 26-ago (conv 3): el cliente contestó «2» al menú
      // 1 Costo / 2 Equilibrio / 3 Premium, el modelo eligió bien la llanta
      // equilibrada… y cotizó DOS unidades. Candado determinístico: si el
      // mensaje es el puro número del menú, la cantidad no fue dicha — juego
      // de 4 con su aclaración horneada. El prompt ya lo pide; esto lo
      // garantiza aunque el turno lo atienda el modelo barato del canary.
      // LA CANTIDAD RARA SE AVISA (Manuel, 27-ago): fuera de 4–8 el bot nombra
      // el número al mandar la pieza, en una línea. No se pregunta —eso cuesta
      // un turno para llegar a la misma respuesta—: si se equivocó lo ve y lo
      // corrige, y si no, ya tiene su precio. Ver `domain/cantidadGrande.ts`.
      let avisoJuego: string | null = null;
      const [facts] = await sql<{ selected_quantity: number | null; tire_size: string | null }[]>`
        select selected_quantity, tire_size from conversations where id=${ctx.conversation.id}
      `;
      // La ficha tiene siete filas sucias (anchos de medida leídos como cantidad): solo vale 1..100.
      const cantidadDeLaFichaValida = cantidadValidaDeLaFicha(facts?.selected_quantity);
      // «la dos», «uno» con letras cuentan igual que «la 2» (`posicionElegida` los traduce).
      const posicionDelMenu = posicionElegida(ctx.currentUserText);
      const eleccionDeMenu = posicionDelMenu !== null ? [String(posicionDelMenu), String(posicionDelMenu)] as const : null;
      // El candado SOLO corrige cuando el «1/2/3» que trae el modelo es el número del menú y
      // no una cantidad declarada: si la ficha ya dice esa misma cantidad, el cliente la pidió
      // («Una 235/75» → menú para 1 → «La 1» = la opción 1 de UNA llanta) y cotizar 4 cambiaría
      // el pedido en silencio (chat 39519, 9-nov). Con menú de 4 y «La 1» (39991) la ficha no
      // dice 1, y el candado sigue pasando 1 → 4.
      if (eleccionDeMenu && items[0].cantidad === Number(eleccionDeMenu[1]) && cantidadDeLaFichaValida !== items[0].cantidad) {
        const [ultimoSaliente] = await sql<{ content: string | null }[]>`
          select content from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and role='assistant' and type='text'
          order by created_at desc limit 1
        `;
        if (traeMarcaDelMenu(ultimoSaliente?.content)) {
          items = [{ ...items[0], cantidad: 4 }];
          avisoJuego = "Se la hice por juego de 4 llantas; si necesita otra cantidad, me avisa y se la ajusto al toque.";
        }
      }
      const quantityWasConfirmed = cantidadDeLaFichaValida !== null || items[0]?.cantidad === 4;
      // SIN MEDIDA DEL CLIENTE NO HAY COTIZACIÓN (Manuel, 1-sep, conv 13862):
      // la medida la dedujo el bot por el vehículo o por el aro. Se muestran
      // opciones, se pide la medida, y se cotiza recién cuando la manda.
      if (ctx.medidaSinConfirmar) {
        return JSON.stringify({
          error:
            "Cotización bloqueada: la medida de estas llantas la dedujo el bot (por vehículo o por aro) y el cliente todavía no la confirmó. No cotices. Si aún no le mostraste opciones, muéstralas con preparar_opciones; y pide la medida completa del filo de la llanta (ej. 225/65R17) o una foto del costado — si no la ubica, manda guia_medida. En cuanto la mande, búscala con buscar_llanta y ahí sí cotizas.",
        });
      }
      // DOS MEDIDAS SUYAS SIN RESOLVER, NO SE FIRMA NINGUNA (conv 22629): foto
      // de una 225/70R16 y después «225/70 R15». Una pregunta, y después su
      // última palabra manda (`domain/medidaDelCliente.medidaEnDisputa`).
      const disputa = await medidaEnDisputaDelPedido(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.currentUserText,
      );
      if (disputa) {
        return JSON.stringify({
          error: "medida_en_disputa",
          medida_de_la_foto: disputa.foto,
          medida_escrita: disputa.escrita,
          regla: `Cotización bloqueada: en la foto se lee ${disputa.foto} y después el cliente escribió ${disputa.escrita}. `
            + `Pregúntale en UNA línea cuál es la de su llanta, nombrando las dos tal cual: «En la foto se lee ${disputa.foto} y usted escribió ${disputa.escrita}: ¿cuál es la de su llanta?». `
            + "No elijas por él. Con su respuesta, cotizas esa.",
        });
      }
      const menuSinElegir = (ctx.menuSinElegir ?? 0) >= 2;
      const autorizada = !ctx.consultaFueraDeCatalogo && (
        Boolean(ctx.recomendacionEntregada)
        || autorizaCotizacionEnEsteTurno(ctx.currentUserText, Boolean(ctx.aceptoCotizacion), { menuSinElegir })
      );
      // UN MENÚ SIN ELEGIR NO SE FIRMA (auditoría 19-oct, familia 2): «Ok
      // gracias», «Las 4 por favor con tarjeta», «4 llantas / Quiero» a «¿Le
      // cotizo la 1, la 2 o la 3?» dicen que sí o cuántas, no cuál — y el modelo
      // elegía por su cuenta. Huella propia: NO es «este turno no autorizó
      // cotizar», que el Guardián y `prepararSalida` convierten en «¿Se la cotizo?».
      if (!autorizada && menuSinElegir && !ctx.consultaFueraDeCatalogo) {
        console.log(`🔢 Cotización frenada en la conv ${ctx.conversation.id}: menú sin elegir («${(ctx.currentUserText ?? "").slice(0, 40)}»).`);
        ctx.ofertaDelTurno = { tipo: "oferta_de_cotizar", clase: "menu", opciones: ctx.menuSinElegir ?? 3, sinElegir: true };
        return JSON.stringify({
          error: "MENÚ SIN ELEGIR: el cliente no dijo cuál de las opciones quiere (un acuse o una cantidad no eligen). No se cotiza ninguna.",
          siguiente_paso: `Contesta lo que haya preguntado y cierra, sola en su bloque, con «${preguntaCualLeCotizo(ctx.menuSinElegir ?? 3)}». PROHIBIDO elegir por él o anunciar una cotización.`,
        });
      }
      if (
        !autorizada
        || !canGenerateFinalQuote(ctx.currentUserText, ctx.comparedThisTurn, quantityWasConfirmed)
      ) {
        return JSON.stringify({
          error:
            "Cotización bloqueada: este turno no autorizó cotizar llantas, está comparando o acaba de decir que no. No uses una cantidad guardada ni el juego completo de cuatro llantas como permiso de compra. Responde la consulta actual sin empujar una cotización.",
        });
      }
      // El local ya elegido manda en TODAS las preguntas de visita de esta
      // herramienta: re-preguntarlo es el hallazgo «re-pregunta» que el Ángel
      // Guardián corrigió 4 veces el 15-ago (convs 6275 y 6375) — y el texto
      // salía fijo de aquí, así que el arreglo va aquí y no en el prompt.
      const [datosVisita] = await sql<{ nearest_store: string | null }[]>`
        select nearest_store from conversations where id=${ctx.conversation.id}
      `;
      const localElegido = datosVisita?.nearest_store ?? null;
      // Lo que el cliente dijo en ESTA visita, en orden — alimenta las
      // restricciones y la marca pedida, y se lee ANTES del anti-duplicado
      // porque ese candado también tiene que respetarlas.
      const inboundParaContexto = await sql<{ content: string; created_at: Date }[]>`
        select content, created_at from messages
        where conversation_id=${ctx.conversation.id}
          and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at asc, id asc
      `;
      const textosDeLaVisita = [
        ...mensajesDeLaVisitaActual([...inboundParaContexto].reverse())
          .map((m) => m.content)
          .reverse(),
        ctx.currentUserText,
      ];
      // LA MARCA PEDIDA ES UNA RESTRICCIÓN, IGUAL QUE LA MEDIDA. Producción,
      // 31-ago (conv 671): pidió «falken r17 265 70», se cotizó KENDA, y al
      // pedir «las falken» el anti-duplicado le repitió la cotización de la
      // otra marca. Ver domain/consultaConRespaldo.ultimaMarcaPedida.
      //
      // …HASTA QUE EL CLIENTE ELIGE OTRA (Mundillantas, chat 118, 9-dic-2026):
      // preguntó por Kenda, tocó la Falken y se le cotizó; «No solo dos nomas»
      // cambiaba la cantidad y el candado llevó la cotización de vuelta a la
      // Kenda. Lo pedido DESPUÉS de la última cotización manda; si no pidió nada
      // nuevo, la marca vieja sigue solo si la cotización es de esa misma marca
      // (`domain/eleccionDelCliente.marcaPedidaQueSigueVigente`).
      const [ultimaDelCiclo] = await sql<{ marca: string | null; created_at: Date }[]>`
        select items->0->>'brand' as marca, created_at from quotes
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
        order by created_at desc, id desc limit 1
      `;
      const pedidaDespuesDeCotizar = ultimaDelCiclo
        ? ultimaMarcaPedida([
            ...inboundParaContexto.filter((m) => m.created_at > ultimaDelCiclo.created_at).map((m) => m.content),
            ctx.currentUserText,
          ])
        : null;
      // La cotización cuenta como ELEGIDA por el cliente solo si, entre su último
      // pedido de marca y esa cotización, él eligió («la 2», el botón, o nombró
      // la marca cotizada). Si la otra marca la puso el modelo por su cuenta
      // (conv 671: pidió Falken y se cotizó Kenda), el pedido sigue mandando.
      const eligioLaCotizada = (() => {
        if (!ultimaDelCiclo?.marca) return false;
        const antes = inboundParaContexto.filter((m) => m.created_at <= ultimaDelCiclo.created_at);
        let pedido = -1;
        antes.forEach((m, i) => { if (ultimaMarcaPedida([m.content])) pedido = i; });
        if (pedido < 0) return false;
        const marca = ultimaDelCiclo.marca.toLowerCase();
        return antes.slice(pedido + 1).some((m) =>
          posicionElegida(m.content) !== null || (m.content ?? "").toLowerCase().includes(marca));
      })();
      const marcaPedidaVigente = pedidaDespuesDeCotizar ?? marcaPedidaQueSigueVigente({
        marcaPedida: ultimaMarcaPedida(textosDeLaVisita),
        marcaElegidaDespues: eligioLaCotizada ? ultimaDelCiclo!.marca : null,
      });

      // LA LLANTA QUE SE OFRECIÓ ES LA QUE SE COTIZA (Competimotor, chat 3733,
      // 9-dic-2026). El bot preguntó «¿Le cotizo 4 llantas Maxxis MAP5?», el
      // cliente dijo «Ok» y el modelo barato del turno corto mandó el código de
      // la Durun de la lámina anterior: cotización equivocada. Al «Esa no es
      // maxi» le volvió a ofrecer la Maxxis, otro «Ok», otra vez la Durun… y como
      // era idéntica a la de antes, el anti-duplicado no mandó nada. El hecho de
      // la oferta guarda el código: si el cliente aceptó ESA oferta y no nombró
      // otra llanta, se cotiza la ofrecida, traiga el modelo el código que traiga.
      {
        const ofertaAceptada = await leerOfertaVigente(
          ctx.conversation.id, ctx.conversation.current_cycle, { hastaElUltimoDelCliente: true },
        );
        const ofrecido = ofertaAceptada.fuente === "hecho" && ofertaAceptada.oferta?.clase === "una"
          ? ofertaAceptada.oferta.codigo
          : undefined;
        const textoDelCliente = ctx.currentUserText ?? "";
        const llantaOfrecida = ofrecido ? findByCode(ofrecido) : undefined;
        // Si en el «sí» nombra OTRA marca («ok pero la kenda»), manda lo que nombró.
        const palabrasDelCliente = textoDelCliente.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const nombraOtra = MARCAS_DE_LLANTA_CONOCIDAS.some((marca) =>
          new RegExp(`\\b${marca.toLowerCase()}\\b`).test(palabrasDelCliente)
          && !(llantaOfrecida?.brand ?? "").toLowerCase().includes(marca.toLowerCase()));
        const aceptoLaOfrecida = Boolean(ofrecido && llantaOfrecida && aceptaLaOferta(ofertaAceptada, textoDelCliente) && !nombraOtra);
        if (aceptoLaOfrecida && items[0].code !== ofrecido) {
          console.log(`🔁 Conv ${ctx.conversation.id}: se cotiza la llanta ofrecida ${ofrecido}, no ${items[0].code}`);
          items = [{ ...items[0], code: ofrecido! }];
        }
        // LA CANTIDAD QUE LA OFERTA NOMBRÓ (Competimotor, chat 2605, 9-dic-2026):
        // «¿Le cotizo 8 llantas KENDA KR29…?» → «Si» cotiza 8, salvo que el
        // cliente diga otra cantidad en el mismo mensaje.
        const cantidadOfrecida = ofertaAceptada.oferta?.clase === "una" ? ofertaAceptada.oferta.cantidad : undefined;
        if (aceptoLaOfrecida && cantidadOfrecida && items.length === 1 && items[0].cantidad !== cantidadOfrecida
          && cantidadDelTexto(textoDelCliente, null, ctx.mensajeCitado ?? null) === null) {
          console.log(`🔁 Conv ${ctx.conversation.id}: se cotizan las ${cantidadOfrecida} que la oferta nombró, no ${items[0].cantidad}`);
          items = [{ ...items[0], cantidad: cantidadOfrecida }];
        }
      }

      // Candado anti-duplicado (caso KLEVER, 5-ago: dos números de cotización
      // para la misma compra en 10 minutos). Determinístico: si YA existe una
      // cotización reciente por el MISMO producto y cantidad, no se genera
      // otra — se le recuerda al cliente la vigente. El prompt también lo
      // prohíbe, pero el prompt es una petición; esto es un candado.
      const [reciente] = await sql<{ quote_number: string; total: string | number; items: unknown }[]>`
        select quote_number, total, items from quotes
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and created_at > now() - interval '30 minutes'
        order by created_at desc limit 1
      `;
      if (reciente?.quote_number) {
        const lineasPrevias = Array.isArray(reciente.items) ? reciente.items as Array<{ code?: string; quantity?: number; brand?: string }> : [];
        const mismoPedido = lineasPrevias.length === items.length
          && lineasPrevias.every((l, i) => l.code === items[i]?.code && l.quantity === items[i]?.cantidad);
        // «Sigue vigente» SOLO si la vigente es de la marca que el cliente
        // está pidiendo: la de KENDA no responde un pedido de FALKEN.
        const marcaCoincide = !marcaPedidaVigente
          || lineasPrevias.some((l) => esDeLaMarcaPedida(String(l.brand ?? ""), marcaPedidaVigente));
        // UN «OK» NO PIDE QUE LE REPITAN LA COTIZACIÓN (conv 3, 18-sep; conv
        // 19879): si lo que escribió es un acuse y la cotización idéntica ya
        // salió, no hay nada que reenviar ni que volver a preguntar.
        if (mismoPedido && marcaCoincide && esAcuseSimple(ctx.currentUserText ?? "")) {
          return JSON.stringify({
            ya_enviada: true,
            regla: "Esa cotización YA se le envió en esta conversación y el cliente solo respondió un acuse. En ESTE turno NO se generó ni se guardó ninguna cotización: PROHIBIDO decir «quedó guardada», «le envié la cotización», «listo, cotizada» o cualquier cosa que suene a una cotización nueva (Competimotor, chat 3733). NO la reenvíes, NO digas que sigue vigente y NO repitas la pregunta del local ni del día si ya la hiciste: contesta en una línea corta y quédate disponible.",
          });
        }
        if (mismoPedido && marcaCoincide) {
          return JSON.stringify({
          mensaje_para_enviar: `Su cotización sigue vigente por $${Number(reciente.total).toFixed(2)} 👍\n---\n${
            localElegido
              ? `¿Qué día le queda bien pasar por *${localElegido}* a verlas?`
              : PREGUNTA_DE_LOCAL_PARA_VER
          }`,
          });
        }
      }
      await ensureCatalogReady();
      const restricciones = restriccionesDeLlanta(textosDeLaVisita);
      // CANDADO DE MEDIDA — cotizar es firmar un precio, y el precio depende
      // de la medida. El 13-ago (chat 5499) el cliente pidió 265/70R16, el
      // modelo derivó a una búsqueda por aro y firmó una 225/70R16: $82,84
      // menos en el juego, con número de cotización que el cliente podía
      // presentar en el local. Aquí no se corrige al modelo con una
      // sugerencia: no se firma una medida que el cliente nunca pidió.
      //
      // Y solo cuenta lo que pidió en ESTA visita. El 26-ago (conv 4732) el
      // mismo cliente había comprado 13 días antes en 265/65R17 y volvió por
      // una 235/70R15: como el ciclo solo rota al cerrar la conversación, las
      // dos medidas figuraban «pedidas» y el candado se dio vuelta —bloqueó la
      // equivalente correcta y aprobó la de hace 13 días—. Ver
      // `mensajesDeLaVisitaActual`.
      const permitidas = await medidasDelPedido(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.currentUserText,
      );
      // LA LLANTA YA COTIZADA EN EL CICLO CONSERVA SU MEDIDA (Mundillantas, chat
      // 118, 9-dic-2026): pidió 235/50R19, después «Y en 235/55» (sin aro), eligió
      // la Falken 235/55R19 y se le cotizó. «No solo dos nomas» la recotizaba y
      // este candado, sin la 235/55R19 entre las «pedidas», la cambiaba por la
      // misma Falken en 235/50R19. La medida de una llanta que ya se le cotizó en
      // este ciclo ya fue aceptada: cambiar la cantidad no cambia la llanta.
      let codigoYaCotizadoEnElCiclo: string | null = null;
      {
        const [yaCotizada] = await sql<{ medida: string | null }[]>`
          select items->0->>'sizeLabel' as medida from quotes
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and items->0->>'code' = ${items[0]?.code ?? ""}
          order by created_at desc limit 1
        `;
        if (yaCotizada) codigoYaCotizadoEnElCiclo = items[0].code;
        if (yaCotizada?.medida && !medidaEstaPedida(yaCotizada.medida, permitidas)) {
          console.log(`📏 Conv ${ctx.conversation.id}: ${items[0].code} ya se cotizó en ${yaCotizada.medida} en este ciclo; esa medida vale.`);
          permitidas.push(yaCotizada.medida);
          // La ficha pasa a esa medida: es la que el cliente eligió y se le cotizó.
          // Sin esto el Guardián leía la medida vieja de la ficha y le decía al
          // cliente «no la tome en cuenta» sobre la cotización correcta.
          await updateConversationFacts(ctx.conversation.id, { tireSize: yaCotizada.medida });
        }
      }
      const lines: QuoteLine[] = [];
      /**
       * Lo que se pidió contra lo que hay HOY (P-02, reunión del 25-ago).
       *
       * Joaquín: «hay una medida 195/55R15 con UNA unidad y el bot cotiza las 4
       * llantas de esa unidad». No se bloquea la cotización: el stock que llega
       * de Contífico viene desfasado y negarse pierde la venta justo cuando en
       * bodega sí están — que es el caso más común. Se avisa.
       */
      let stockCorto: { stock_hoy: number; solicitadas: number } | null = null;
      // Qué ofreció el bot, del HECHO guardado al enviar (regla del 20-oct).
      // Cortado en el último mensaje del cliente: si en este turno ya salió una
      // pieza (preparar_opciones), sin el corte su mensaje contaría como uno «en
      // el medio» y un «Ok» a la equivalente no consentiría (revisión final 21-oct).
      const ofertaLeida = await leerOfertaVigente(
        ctx.conversation.id, ctx.conversation.current_cycle, { hastaElUltimoDelCliente: true },
      );
      for (const item of items) {
        const candidatos = await resolvePresentedProduct(ctx.conversation.id, item.code);
        if (candidatos.length > 1) {
          // NO es «no hay». El cliente pidió un modelo que Depot surte en
          // varias versiones y hay que preguntarle cuál — decirle que no existe
          // es mentirle y matar la venta, que es lo que pasaba con las
          // populares (Wildpeak, 12-ago).
          return JSON.stringify({
            error: `«${item.code}» no señala una sola llanta: hay ${candidatos.length} que encajan.`,
            opciones: candidatos.slice(0, 5).map(etiquetaOpcion),
            siguiente_paso:
              "NO le digas al cliente que no hay. Tiene lo que pidió, en varias versiones. " +
              "Pregúntale cuál quiere con una frase corta (la diferencia entre ellas en media línea) " +
              "y vuelve a llamar preparar_cotizacion con el CÓDIGO exacto de la que elija.",
          });
        }
        let product = candidatos[0];
        if (!product) {
          return JSON.stringify({
            error: `Código ${item.code} no existe en el catálogo. Vuelve a buscar la llanta.`,
          });
        }
        const ajena = errorDeMedidaAjena(
          { ...ctx, medidasAjenas: ctx.medidasAjenas ?? await medidasAjenasDelChat(ctx.conversation.id, ctx.conversation.current_cycle) },
          product.sizeLabel,
        );
        if (ajena) return ajena;
        if (product.availability === "out") {
          return JSON.stringify({
            error: `${product.brand} ${product.design} está agotada. Busca otra opción disponible antes de cotizar.`,
          });
        }
        if (violaRestriccionesDeLlanta(product.sizeLabel, restricciones)) {
          return JSON.stringify({
            error: `MEDIDA RECHAZADA: el cliente ya descartó el ancho ${product.sizeLabel ?? "de esa llanta"} por calce, roce o consumo. No se cotiza.`,
            siguiente_paso:
              "Busca una opción que respete la restricción que dio el cliente o deriva al asesor si hace falta confirmar equivalencias. No vuelvas a ofrecer la medida rechazada.",
          });
        }
        // CANDADO DE MARCA — gemelo del de medida. Producción, 31-ago
        // (conv 671): «necesito falken r17 265 70» terminó en cotización de
        // KENDA. Cotizar es firmar; si el cliente pidió una marca, la firma es
        // de ESA marca. Rescate antes de bloquear: si entre lo presentado hay
        // una sola de la marca pedida (afinada por tipo si lo dijo), esa es la
        // que él está señalando y esa se cotiza. Ninguna o varias → error con
        // instrucciones, nunca una cotización de otra marca en silencio.
        // LO QUE SEÑALA EN PANTALLA NO ES «OTRA MARCA EN SILENCIO» (conv 3,
        // 7-sep): pidió Venom, el bot dijo que no hay y mostró Falken y Kenda;
        // el cliente contestó «1» y luego «ok» a «¿Le cotizo la KENDA KR608?»,
        // y este candado bloqueó las dos veces. Elegir de la lámina (número,
        // escalón, nombre) o aceptar la pregunta que la nombra ES aceptar el
        // cambio de marca.
        const presentados = await productosPresentados(ctx.conversation.id);
        // EL TURNO entero del bot, no su última fila: «la FALKEN … está en
        // $149.66» y «¿Se la cotizo?» salen en filas aparte (chat 25741).
        const filasRecientes = await sql<{ role: string; content: string | null }[]>`
          select role, content from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and type='text' ${soloLoDelTurno()}
          order by created_at desc, id desc limit 8
        `;
        const enOrden = [...filasRecientes].reverse();
        while (enOrden.length > 1 && enOrden.at(-1)?.role === "user" && enOrden.at(-2)?.role === "user") enOrden.pop();
        const turnoPrevioDelBot = ultimoTurnoDelBot(enOrden);
        const senalada = eleccionDeLaVitrina(
          ctx.currentUserText ?? "",
          presentados.map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null })),
        );
        // LA PREGUNTA QUE NOMBRA ESTA LLANTA, CON O SIN LA MARCA DELANTE. Chat
        // 25741 (5-oct): la clienta usaba Continental; el bot preguntó «¿Le
        // cotizo la 3, *FALKEN WILDPEAK A/T TRAIL*?» y «¿Le cotizo la *FALKEN
        // WILDPEAK A/T TRAIL* en *215/60R17*?», ella dijo «Si por favor» y «Si»,
        // y este candado bloqueó cuatro veces: buscaba el diseño pegado a «la».
        // Ahora vale cualquier oferta de cotizar del último turno que nombre el
        // diseño, y el sí es el mismo `respondeQueSi` de toda la oferta aceptada.
        const disenoNormalizado = (product.design ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
        const turnoNormalizado = turnoPrevioDelBot.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
        const preguntaPorEsta = Boolean(disenoNormalizado)
          && turnoNormalizado.includes(disenoNormalizado)
          && ofreceCotizarEn(turnoPrevioDelBot);
        const acepta = respondeQueSi(ctx.currentUserText ?? "");
        // EL SÍ A LA LLANTA QUE EL BOT OFRECIÓ POR TEXTO, aunque no saliera en la
        // lámina (Mundillantas, chat 2256, 21-dic-2026): pidió Continental, el bot
        // ofreció «¿Quiere que le cotice la Maxxis MAZ1 en 205/55R16?», él dijo
        // «Si» y este candado lo mandaba al asesor. Solo con el código exacto en el hecho.
        const aceptoLaOfrecida = ofertaLeida.fuente === "hecho" && ofertaLeida.oferta?.codigo === product.code
          && consienteEsta(ofertaLeida, { codigo: product.code, medida: product.sizeLabel }, ctx.currentUserText ?? "");
        const eligioDeLaPantalla = aceptoLaOfrecida || presentados.some((p) => p.code === product.code) && (
          respuestaDePreferencia(ctx.currentUserText ?? "") !== null
          || (senalada?.tipo === "una" && senalada.opcion.codigo === product.code)
          || (ofertaLeida.fuente === "hecho"
            ? consienteEsta(ofertaLeida, { codigo: product.code, medida: product.sizeLabel }, ctx.currentUserText ?? "")
            : preguntaPorEsta && acepta)
        );
        if (marcaPedidaVigente && !esDeLaMarcaPedida(product.brand, marcaPedidaVigente) && eligioDeLaPantalla) {
          console.log(`✅ Cambio de marca aceptado en pantalla en la conv ${ctx.conversation.id}: ${marcaPedidaVigente} → ${product.brand} ${product.design}`);
        }
        if (marcaPedidaVigente && !esDeLaMarcaPedida(product.brand, marcaPedidaVigente) && !eligioDeLaPantalla) {
          const presentadosDeLaMarca = presentados.filter(
            (candidato) =>
              esDeLaMarcaPedida(candidato.brand, marcaPedidaVigente)
              && candidato.availability !== "out"
              && !violaRestriccionesDeLlanta(candidato.sizeLabel, restricciones)
              && (permitidas.length === 0 || medidaEstaPedida(candidato.sizeLabel, permitidas)),
          );
          const tipo = tipoSolicitadoEn([ctx.currentUserText]);
          const afinados = tipo
            ? presentadosDeLaMarca.filter((c) => `${c.design} ${c.sizeLabel}`.toUpperCase().includes(tipo.toUpperCase()))
            : presentadosDeLaMarca;
          const candidatosDeMarca = afinados.length ? afinados : presentadosDeLaMarca;
          if (candidatosDeMarca.length === 1) {
            const delaMarca = candidatosDeMarca[0];
            console.log(
              `🔁 Cotización redirigida a la marca pedida: ${item.code} (${product.brand}) → `
              + `${delaMarca.code} (${delaMarca.brand}) en la conv ${ctx.conversation.id}`,
            );
            await createBotAlert({
              conversationId: ctx.conversation.id,
              cycle: ctx.conversation.current_cycle,
              type: "marca_no_coincide",
              priority: "medium",
              summary: `Se corrigió la marca antes de cotizar: ${product.brand} → ${delaMarca.brand}`,
              exactReason:
                `El bot iba a cotizar ${product.brand} ${product.design} y el cliente pidió ${marcaPedidaVigente}. `
                + `Se cotizó ${delaMarca.brand} ${delaMarca.design} ${delaMarca.sizeLabel} (código ${delaMarca.code}), presentada en pantalla.`,
              suggestedAction: "Revisar que la cotización enviada sea la marca que el cliente está pidiendo.",
              dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:marca_redirigida:${delaMarca.code}`,
            }).catch(() => undefined);
            items = [{ ...items[0], code: delaMarca.code }];
            product = delaMarca;
          } else {
            if (candidatosDeMarca.length === 0) {
              ctx.ofertaDelTurno = {
                tipo: "oferta_de_cotizar", clase: "una", codigo: product.code,
                ...(product.sizeLabel ? { medida: product.sizeLabel } : {}),
              };
            }
            return JSON.stringify({
              error: `MARCA PEDIDA: el cliente pidió ${marcaPedidaVigente} y esta llanta es ${product.brand ?? "de otra marca"}. No se cotiza otra marca en silencio.`,
              ...(candidatosDeMarca.length > 1
                ? { opciones: candidatosDeMarca.slice(0, 5).map(etiquetaOpcion) }
                : {}),
              siguiente_paso: candidatosDeMarca.length > 1
                ? `Hay varias ${marcaPedidaVigente} presentadas: pregúntale cuál quiere (la diferencia en media línea) y vuelve a cotizar con ese código.`
                : `Si no le mostraste ${marcaPedidaVigente} en esta medida, búscala con buscar_llanta. Si no hay, pregúntale UNA sola vez, sola en su bloque: «No tengo ${marcaPedidaVigente} en ${product.sizeLabel ?? "su medida"}; ¿le cotizo la *${product.brand ?? ""} ${product.design ?? ""}*?». Su sí a ESA pregunta autoriza el cambio de marca y el turno siguiente cotiza (chat 25741: sin esta pregunta no había forma de aceptarlo).`,
            });
          }
        }
        if (!medidaEstaPedida(product.sizeLabel, permitidas)) {
          // RESCATE ANTES DE BLOQUEAR — el caso 4732 no fue el modelo eligiendo
          // mal una llanta: fue arrastrando el CÓDIGO de la compra anterior
          // («la Falken» del 13-ago) cuando el cliente estaba señalando la
          // Falken que acababa de ver en pantalla, el mismo modelo en su
          // medida. Si entre las opciones presentadas hay UNA sola de ese
          // mismo modelo y su medida sí está pedida, esa es la que el cliente
          // señaló y esa se cotiza. No es adivinar una medida: es respetar la
          // que él vio y aceptó. Cualquier duda —ninguna o varias— cae al
          // bloqueo de siempre.
          const mismoModelo = (await productosPresentados(ctx.conversation.id)).filter(
            (candidato) =>
              `${candidato.brand} ${candidato.design}`.trim().toLowerCase()
                === `${product.brand} ${product.design}`.trim().toLowerCase()
              && medidaEstaPedida(candidato.sizeLabel, permitidas)
              && candidato.availability !== "out",
          );
          if (mismoModelo.length === 1) {
            const enPantalla = mismoModelo[0];
            console.log(
              `🔁 Cotización redirigida a la opción presentada: ${item.code} (${product.sizeLabel}) → `
              + `${enPantalla.code} (${enPantalla.sizeLabel}) en la conv ${ctx.conversation.id}`,
            );
            await createBotAlert({
              conversationId: ctx.conversation.id,
              cycle: ctx.conversation.current_cycle,
              type: "medida_no_coincide",
              priority: "medium",
              summary: `Se corrigió la medida antes de cotizar: ${product.sizeLabel} → ${enPantalla.sizeLabel}`,
              exactReason:
                `El bot iba a cotizar ${product.brand} ${product.design} ${product.sizeLabel} (código ${item.code}), `
                + `que no es de lo que pidió el cliente (${permitidas.join(" o ")}). Se cotizó la misma llanta en `
                + `${enPantalla.sizeLabel} (código ${enPantalla.code}), que es la que él tenía en pantalla.`,
              suggestedAction: "Revisar que la cotización enviada sea la medida que el cliente está comprando.",
              dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:medida_redirigida:${enPantalla.code}`,
            }).catch(() => undefined);
            items = [{ ...items[0], code: enPantalla.code }];
            product = enPantalla;
          }
        }
        if (!medidaEstaPedida(product.sizeLabel, permitidas)) {
          await registrarMedidaQueNoCoincide(ctx.conversation, {
            pedida: permitidas.join(" o "),
            cotizada: product.sizeLabel ?? "sin medida",
            producto: `${product.brand} ${product.design}`,
          });
          return JSON.stringify({
            error: `MEDIDA DISTINTA: el cliente pidió ${permitidas.join(" o ")} y ${product.brand} ${product.design} es ${product.sizeLabel ?? "de otra medida"}. No se cotiza.`,
            // Conv 23080 (24-sep): esta regla le DICTABA «le entra la 215/60R17»
            // por una 235/60R17 (−3,4 %), y la 235/60R17 sí tenía stock. El
            // «le entra» solo se dicta si el juez dice que equivale.
            siguiente_paso: siguientePasoPorMedidaDistinta(permitidas, product.sizeLabel),
          });
        }
        // LA EQUIVALENTE TIENE QUE SERVIRLE (auditoría 19-oct, chats 26218 y
        // 22492). La lámina que la declaró pudo no saber —o no mirar— lo que el
        // cliente pidió además de la medida: «Extra Load» en la etiqueta de la
        // puerta (salió COT-MV6ZKE43, 4 × 245/50R20 102V por $980,44, a una
        // 265/45R20 XL) o «más ancha» dicho un turno antes (una 185/70R14 a quien
        // usa 205/60R14). Se juzga eso y solo eso: la equivalencia por medida de
        // lo ya declarado no se vuelve a discutir (caso sano 4732). Lo que el
        // cliente escribió él mismo es su medida y no pasa por acá.
        {
          const suyas = medidasPermitidas(textosDeLaVisita, facts?.tire_size ?? null);
          if (suyas.length && product.sizeLabel && !medidaEstaPedida(product.sizeLabel, suyas)) {
            const delCiclo = inboundParaContexto.map((m) => m.content).concat(ctx.currentUserText ?? "");
            const direccion = direccionVigente(delCiclo);
            const carga = requisitoDeCarga(delCiclo);
            const vaParaOtroLado = direccion && !suyas.some((m) => respetaDireccion(m, product.sizeLabel!, direccion));
            const noLlevaLaCarga = carga && !suyas.some((m) => cargaAlcanza(carga, m, product));
            if (vaParaOtroLado || noLlevaLaCarga) {
              const queFalta = noLlevaLaCarga
                ? `no lleva la carga que pide su llanta (${carga!.indice ? `índice ${carga!.indice}` : "Extra Load / XL"}; esta es ${product.loadSpeed?.code ?? "sin índice en catálogo"})`
                : `no es ${direccion === "mas_ancha" ? "más ancha" : direccion === "mas_angosta" ? "más angosta" : direccion === "mas_alta" ? "más alta" : "más baja"} que su ${suyas.join(" / ")}, que es lo que pidió`;
              console.log(`🛑 Equivalente que no le sirve en la conv ${ctx.conversation.id}: ${product.brand} ${product.design} ${product.sizeLabel} — ${queFalta}`);
              await registrarMedidaQueNoCoincide(ctx.conversation, {
                pedida: suyas.join(" o "),
                cotizada: product.sizeLabel,
                producto: `${product.brand} ${product.design}`,
              });
              return JSON.stringify({
                error: `EQUIVALENTE QUE NO LE SIRVE: ${product.brand} ${product.design} ${product.sizeLabel} ${queFalta}. No se cotiza.`,
                siguiente_paso:
                  `PROHIBIDO cotizarla, decirle que «le entra» o llamarla «equivalente». Dile con una frase que en su medida exacta no tienes una que le sirva por eso, y que el asesor le confirma si llega su medida: «${LINEA_SIN_STOCK_EXACTO}»`,
              });
            }
          }
        }
        // LA EQUIVALENTE NO SE FIRMA SIN SU SÍ (auditoría 2-6 sep, familia D,
        // conv 14687): la medida está «permitida» porque el bot la declaró
        // como equivalente, pero el cliente nunca la aceptó — dijo «Ok» a
        // «¿Le muestro alternativas?». Si la llanta es de otra medida que las
        // que él escribió, hace falta la pregunta «¿Le cotizo la X en MEDIDA?»
        // (o que él la nombre). Ver domain/equivalentePendiente.ts.
        {
          const medidasEscritas = medidasPermitidas(textosDeLaVisita, facts?.tire_size ?? null);
          // La oferta VIVA, no la última fila: el «Si» puede contestar la
          // pregunta de un turno atrás (chat 27992, ver `ultimaOfertaDeCotizar`).
          const filasParaOferta = await sql<{ role: string; content: string | null }[]>`
            select role, content from messages
            where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
              and type='text' ${soloLoDelTurno()}
            order by created_at desc, id desc limit 10
          `;
          const enOrdenOferta = [...filasParaOferta].reverse();
          const ultimoDelBotTexto = [...enOrdenOferta].reverse().find((f) => f.role === "assistant")?.content ?? null;
          // Con el hecho guardado, el consentimiento es «la oferta vigente nombró
          // ESTA llanta y dijo que sí»; el texto del bot ya no se relee.
          const consienteLaOfrecida = ofertaLeida.fuente === "hecho"
            && consienteEsta(ofertaLeida, { codigo: product.code, medida: product.sizeLabel }, ctx.currentUserText ?? "");
          // La que ya se le cotizó en este ciclo ya tuvo su sí (chat 118).
          const yaLaAcepto = product.code === codigoYaCotizadoEnElCiclo;
          if (!consienteLaOfrecida && !yaLaAcepto && equivalenteSinConsentimiento({
            medidaProducto: product.sizeLabel,
            nombreProducto: `${product.brand} ${product.design}`,
            medidasDelCliente: medidasEscritas,
            ultimoMensajeDelBot: ofertaLeida.fuente === "hecho" ? null : ultimaOfertaDeCotizar(enOrdenOferta) ?? ultimoDelBotTexto,
            textoDelCliente: ctx.currentUserText,
            textosDelCliente: textosDeLaVisita,
            aroDelCliente: aroDadoPorElCliente(textosDeLaVisita),
          })) {
            const pregunta = preguntaDeEquivalente({
              recomendacion: `${product.brand} ${product.design}`,
              medida: product.sizeLabel ?? null,
            });
            console.log(`🛑 Equivalente sin consentimiento en la conv ${ctx.conversation.id}: ${product.brand} ${product.design} ${product.sizeLabel}`);
            ctx.ofertaDelTurno = {
              tipo: "oferta_de_cotizar", clase: "una", codigo: product.code,
              ...(product.sizeLabel ? { medida: product.sizeLabel } : {}),
            };
            return JSON.stringify({
              error: `EQUIVALENTE SIN SU SÍ: ${product.brand} ${product.design} es ${product.sizeLabel} y el cliente pidió ${medidasEscritas.join(" o ") || "otra medida"}; todavía no aceptó esa medida. No se cotiza.`,
              siguiente_paso: equivaleAAlguna(medidasEscritas, product.sizeLabel) || !medidasEscritas.length
                ? `Dile en una frase que en su medida no tienes y que le entra la ${product.sizeLabel}, y cierra en un mensaje aparte (---) EXACTAMENTE con: «${pregunta}». La cotización sale en el turno en que diga que sí.`
                : `La ${product.sizeLabel} NO es equivalente de su ${medidasEscritas.join(" / ")}: PROHIBIDO decirle que le entra ni ofrecérsela como equivalente. `
                  + `Si él mismo la nombró y quiere cambiar de medida, pregúntale EXACTAMENTE «${pregunta}» avisándole que es otra medida y que el asesor confirma el calce; si no, díselo así: «En su medida exacta no tengo stock; le pido al asesor que confirme si llega.»`,
            });
          }
        }
        // El cero ya lo atajó `availability === "out"`; lo que queda aquí es el
        // stock corto de verdad: 1, 2 o 3 unidades contra un juego de 4. Va
        // DESPUÉS del candado de medida: si el rescate cambió la llanta, el
        // stock que importa es el de la que de verdad se va a cotizar.
        //
        // LA CAJA TAMBIÉN SABE DECIR QUE NO (27-ago, conv 11720). Hasta hoy
        // esto solo AVISABA: se firmaba el juego completo y detrás salía «hoy
        // tengo 1 y usted pidió 4». Un aviso pegado detrás de una promesa no
        // deshace la promesa — el cliente se lleva al local un papel por
        // $423.52 de una llanta de la que hay una. Por debajo de
        // `alcanzaParaVender` no se firma: se dice cuántas hay y se ofrece.
        // Por encima —3 de 4, el desfase de Contífico del que habló Joaquín—
        // se firma y se avisa, igual que antes.
        if (!alcanzaParaVender(product.stock, item.cantidad)) {
          await createBotAlert({
            conversationId: ctx.conversation.id,
            cycle: ctx.conversation.current_cycle,
            type: "stock_insuficiente",
            priority: "high",
            summary: `No se firmó el juego: ${item.cantidad} pedidas y ${product.stock} en catálogo`,
            exactReason:
              `El bot iba a cotizar ${item.cantidad} × ${product.brand} ${product.design} ${product.sizeLabel} ` +
              `y hoy hay ${product.stock} en el catálogo. Por debajo de la mitad de lo pedido no se firma: ` +
              "se le dijo al cliente cuántas hay y se le ofreció el pedido o la equivalente.",
            suggestedAction:
              `Confirmar en bodega cuántas ${product.brand} ${product.design} ${product.sizeLabel} hay de verdad. ` +
              "Si están, avisale al cliente y se cotiza el juego completo.",
            dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:stock_no_alcanza:${product.code}`,
          }).catch(() => undefined);
          console.warn(
            `🚫 Cotización no firmada por stock en la conv ${ctx.conversation.id}: ` +
            `${item.cantidad} pedidas, ${product.stock} de ${product.code}`,
          );
          return JSON.stringify({
            error: "stock_no_alcanza",
            stock_hoy: product.stock,
            solicitadas: item.cantidad,
            llanta: `${product.brand} ${product.design} ${product.sizeLabel}`,
            regla:
              `NO se cotiza. De ${product.brand} ${product.design} ${product.sizeLabel} hoy hay ` +
              `${product.stock} y el pedido es de ${item.cantidad}: firmar el juego completo sería prometerle ` +
              "al cliente algo que no está. Dile en UNA línea cuántas hay hoy, sin rodeos, y ofrécele en el " +
              "MISMO mensaje las dos salidas: (1) cotizarle las que hay ahora, (2) que el asesor le consiga " +
              "el resto por pedido. Si acepta las que hay, vuelve a llamar generar_cotizacion con esa cantidad. " +
              "PROHIBIDO cotizar la cantidad original, y PROHIBIDO terminar el turno solo con la mala noticia.",
          });
        }
        if (item.cantidad > product.stock) {
          stockCorto = { stock_hoy: product.stock, solicitadas: item.cantidad };
        }
        // El precio que se firma, la promoción y el IVA: services/lineaDeCotizacion.ts.
        lines.push(await lineaDeCotizacion(product, item.cantidad));
      }
      const baseQuote = buildQuote(lines, nombre_cliente, ctx.customerPhone);
      const baseCents = Math.round(baseQuote.total * 100);
      let activeDiscount = await getActiveDiscountOffer(ctx.conversation.id);
      if (!activeDiscount) {
        activeDiscount = await materializePendingDiscount(ctx.conversation.id, baseCents);
      }
      // El descuento se RECALCULA contra esta cotización (16-ago).
      //
      // `getActiveDiscountOffer` devuelve la oferta viva del CICLO, no de una
      // cotización concreta, y su `discountAmountCents` es un monto fijo que se
      // calculó una sola vez contra la cotización que existía cuando el asesor
      // lo autorizó. Reinyectarlo tal cual en una cotización posterior daba dos
      // resultados malos: un descuento desproporcionado si la nueva era más
      // barata, y —cuando ya no cabía— un throw de `buildQuote` que, sin
      // captura en ninguna capa, dejaba al cliente sin ninguna respuesta.
      //
      // Con `kind` + `valueCents` se recalcula: un 10 % sigue siendo el 10 % de
      // lo que se está firmando ahora. Si aun así no cabe (un monto fijo mayor
      // que el total nuevo), se sigue SIN descuento en vez de tumbar el turno:
      // el aviso de la oferta lo da igual `withDiscountNotice`.
      let descuentoAplicado: { amount: number; reason: string; condition: string; expiresAt: Date | null } | undefined;
      if (activeDiscount) {
        try {
          const recalculado = calculateDiscount(baseCents, activeDiscount.kind, activeDiscount.valueCents);
          descuentoAplicado = {
            amount: recalculado.discountAmountCents / 100,
            reason: activeDiscount.reason,
            condition: activeDiscount.condition,
            expiresAt: activeDiscount.expiresAt,
          };
        } catch (error) {
          console.warn(
            `⚠️ El descuento ${activeDiscount.id} no cabe en esta cotización (base $${baseQuote.total}); se cotiza sin él:`,
            error instanceof Error ? error.message : error,
          );
        }
      }
      const quote = buildQuote(lines, nombre_cliente, ctx.customerPhone, descuentoAplicado);
      // El número de venta es el de cotización con otra etiqueta, NO un resumen
      // de sus dígitos: `quote.number` es base36 de la fecha («COT-MSUX5R4W»),
      // así que quitarle las letras dejaba cero, uno o dos caracteres. En la
      // base de Depot eso produjo 148 cotizaciones con solo 68 números
      // distintos, 28 de ellos literalmente «AV-», y ese texto es el que sale
      // en el aviso al asesor. Conservando el sufijo entero es único por
      // construcción.
      const saleNumber = `AV-${quote.number.replace(/^COT-/, "")}`;
      const [productoDelCatalogo] = await resolvePresentedProduct(ctx.conversation.id, items[0].code);
      if (!productoDelCatalogo) throw new Error("La opción confirmada dejó de ser inequívoca; vuelve a mostrar las opciones antes de cotizar");
      // Con la promoción por cantidad del panel ya aplicada para esta cantidad:
      // la pieza y el texto leen el mismo precio que se firmó arriba.
      const product = productoParaCantidad(productoDelCatalogo, items[0].cantidad);

      // Los números que el cliente lee en el chat salen de la MISMA cotización
      // que se firma, no del catálogo en memoria. `lines[0]` ya trae el precio
      // confirmado contra el Interbot unas líneas más arriba; leerlo otra vez de
      // `product.minimumPriceWithTax` era lo que hacía que el total del chat y
      // el de la pieza pudieran no coincidir.
      const preciosFirmados = lines.length === 1
        ? {
            // Los dos se llenan siempre en el `lines.push` de arriba.
            unitarioConIva: lines[0].salePriceWithTax!,
            listaConIva: lines[0].listPriceWithTax!,
            total: quote.total,
            segundaLlanta: lines[0].segundaLlanta ?? null,
          }
        : undefined;

      // Los mismos beneficios que van en el texto van dibujados en la pieza,
      // filtrados por marca y cantidad de esta compra concreta.
      const beneficiosPieza = [
        ...await applicableBenefitTexts({ brands: [product.brand], quantity: items[0].cantidad }),
        // Regalos de la pestaña Promociones: van dibujados con los demás beneficios.
        ...textosDeRegalos(product),
      ];

      // Imagen de cotización (pieza principal); PDF si lo piden o si falla.
      const imageName = `Cotizacion-${business.name.replace(/\s/g, "")}-${quote.number}.png`;
      const visual = await sendVisual(
        ctx.conversation.id,
        ctx.customerPhone,
        async () =>
          renderQuoteImage({
            number: quote.number,
            dateLabel: dateLabel(),
            identidad: await identidadDelChat(ctx.conversation.id),
            ...(await getPiecesConfig()),
            brandProfiles: await brandProfilesForRender(),
            benefits: beneficiosPieza,

            // La pieza dibuja las pares con el 60 %; acá solo se le pasa.
            lines: [{ ...await toRenderLine(product, items[0].cantidad), segundaLlanta: lines[0].segundaLlanta }],
            subtotal: quote.subtotal,
            iva: quote.tax,
            total: quote.total,
            discountAmount: quote.discountAmount,
            discountCondition: quote.discountCondition,
            offerExpiresAt: quote.offerExpiresAt,
          }),
        `Cotización lista${quote.offerExpiresAt ? ` · oferta hasta ${quote.offerExpiresAt.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" })}` : ""} 🏁`,
        imageName,
        `cotización ${quote.number}`,
      );
      let filename = imageName;
      let providerId = visual.providerId;
      let pdfEnviado = false;
      if (!visual.ok || incluir_pdf) {
        try {
          // Mismo diseño que la imagen cuando el render funcionó; el PDF
          // clásico de pdfmake queda solo como último recurso.
          const pdf = visual.png
            ? await pngToQuotePdf(visual.png)
            : await renderQuotePdf(quote, await identidadDelChat(ctx.conversation.id));
          const pdfName = `Cotizacion-${business.name.replace(/\s/g, "")}-${quote.number}.pdf`;
          const pdfId = await sendPdf(
            ctx.conversation.id,
            ctx.customerPhone,
            pdf,
            pdfName,
            "Su cotización 📄",
          );
          pdfEnviado = true;
          if (!visual.ok) {
            filename = pdfName;
            providerId = pdfId;
          }
        } catch (err) {
          console.error(`❌ PDF de cotización ${quote.number} falló:`, err);
        }
      }
      if (!visual.ok && !pdfEnviado) {
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "send_error",
          priority: "critical",
          summary: `No se pudo enviar la cotización ${quote.number}`,
          exactReason: `Cotización ${quote.number} generada pero no se pudo enviar imagen ni PDF.`,
          suggestedAction: "Revisar el error y contactar al cliente desde el ticket.",
          dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:quote_send_error:${quote.number}`,
        });
      }
      await appendMessage(
        ctx.conversation.id,
        "assistant",
        `Cotización ${quote.number} enviada por $${quote.total.toFixed(2)}`,
        providerId,
        {
          type: visual.ok ? "image" : "pdf",
          authorKind: "bot",
          status: visual.ok || pdfEnviado ? "sent" : "failed",
          metadata: {
            piece: "quote",
            filename,
            quoteNumber: quote.number,
            // Lo que la cotización le muestra: unitarios con IVA y total (familia 3).
            preciosMostrados: [
              ...quote.lines.map((l) => Number(l.salePriceWithTax)),
              // 4x3 (9-dic-2026): la pieza muestra el precio NORMAL por llanta.
              ...quote.lines.filter(lineaEn4x3).map((l) => Number(l.listPriceWithTax)),
              // Black Friday: la par rebajada y lo que se ahorra también se leen en la pieza.
              ...quote.lines.flatMap((l) => l.segundaLlanta
                ? [l.segundaLlanta.precioConIva, l.segundaLlanta.ahorroConIva]
                : []),
              quote.total,
            ].filter((precio) => Number.isFinite(precio) && precio > 0),
            ...(visual.error ? { renderError: visual.error } : {}),
          },
        },
      );
      const quoteId = await logQuote(
        ctx.conversation.id,
        quote.lines,
        quote.subtotal,
        quote.tax,
        quote.total,
        quote.number,
        saleNumber,
        activeDiscount ?? undefined,
      );
      if (activeDiscount) await attachDiscountOfferToQuote(activeDiscount.id, quoteId);
      await updateConversationFacts(ctx.conversation.id, {
        selectedProductCode: product.code,
        selectedQuantity: items[0].cantidad,
      });
      await logQuoteArtifact({
        conversationId: ctx.conversation.id,
        quoteId,
        kind: "quote",
        products: quote.lines,
        filename,
        providerId,
      });
      await setStage(ctx.conversation.id, "cotizacion_enviada", {
        actor: "customer",
        reason: "Cliente confirmó un modelo y cantidad",
      });
      if (stockCorto) {
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "stock_insuficiente",
          priority: "high",
          summary: `Stock corto en ${quote.number}: ${stockCorto.solicitadas} pedidas y ${stockCorto.stock_hoy} en catálogo`,
          exactReason: `${stockCorto.solicitadas} × ${product.brand} ${product.design} ${product.sizeLabel} (código ${product.code}); el catálogo marca ${stockCorto.stock_hoy}.`,
          suggestedAction: "Confirmar en bodega cuántas hay de verdad y avisarle al cliente antes de que venga al local.",
          // Por conversación, ciclo y producto: una segunda cotización del mismo
          // producto en el mismo ciclo no vuelve a avisar, pero una oportunidad
          // nueva (ciclo nuevo) sí — el stock de la semana pasada no dice nada.
          dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:stock_insuficiente:${product.code}`,
        });
      }
      const quoteAlertKey = `${ctx.conversation.id}:${ctx.conversation.current_cycle}:quote_created:${quote.number}`;
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "quote_created",
        priority: "medium",
        summary: `Nueva cotización ${quote.number} por $${quote.total.toFixed(2)}`,
        exactReason: `${items[0].cantidad} × ${product.brand} ${product.design} ${product.sizeLabel}`,
        suggestedAction: "Revisar la cotización y acompañar al cliente si pide ayuda o confirma visita.",
        dedupeKey: quoteAlertKey,
      });
      await notifyAdvisor({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        eventType: "quote_created",
        dedupeKey: quoteAlertKey,
        title: `Nueva cotización ${quote.number}`,
        reason: `${items[0].cantidad} × ${product.brand} ${product.design} ${product.sizeLabel}`,
        action: "Revisar el ticket y dar seguimiento si el cliente necesita ayuda para concretar.",
        details: [
          `💵 Total: $${quote.total.toFixed(2)}`,
          `🔖 Número de venta: ${saleNumber}`,
          descuentoAplicado ? `🏷️ Descuento extra: $${descuentoAplicado.amount.toFixed(2)} · ${descuentoAplicado.condition}` : "",
        ],
      });
      // El aviso va HORNEADO en el texto, no en la `regla`: este turno sale
      // verbatim por exactToolReply y ahí el modelo no tiene dónde agregarlo
      // (misma lección que el aviso de equivalentes, 20-ago). Y pegado a la
      // cotización, no como bloque aparte: el tope son 4 bloques y el último
      // —el que pide día y local— es el objetivo del turno.
      const avisoStock = stockCorto && nombraElStockAlCliente()
        ? avisoStockCorto(stockCorto.stock_hoy, stockCorto.solicitadas)
        : null;
      const avisoCantidad = !avisoJuego && esCantidadInusual(items[0].cantidad)
        ? avisoDeCantidad(items[0].cantidad)
        : null;
      const cierre = buildStoreChoiceBlocks();
      // Donde atiende Neumo, el cierre lo prueba él (docs/neumo/README.md): dos
      // pruebas sobre el mismo mensaje no dejarían saber cuál de las dos sirvió.
      const varianteDelMensaje = politica.neumo ? "A" : varianteDelCierre(ctx.customerPhone);
      // Con UN solo local no hay nada que elegir: es como si ya lo hubiera
      // elegido, y el cierre va directo al día con la cifra del descuento.
      const localDeLaVisita = localElegido ?? (hayQueElegirLocal ? null : business.stores[0]?.name ?? null);
      // QUIEN NO VA A PASAR POR EL LOCAL NO RECIBE LA INVITACIÓN (familia 2-E,
      // verificación del 28-sep, 3 de 3): «Lo compro por este medio… me envía»
      // recibía «Puede pasar sin compromiso… ¿A cuál local?» + mapas y el
      // guardián lo borraba. La decisión es de `porQueNoPasaPorElLocal`.
      const sinVisita = await porQueNoPasaPorElLocal(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.currentUserText,
      );
      // Las rutas directas tiran este texto y arman el suyo: cuentan ellas, si de verdad preguntan.
      if (!sinVisita && !descuentoAplicado && !ctx.descartaElTexto) {
        await anotarExposicion(localDeLaVisita ? "motivo_dia" : "invitacion", ctx.conversation.id, ctx.customerPhone);
      }
      // PRUEBA PAR / IMPAR del mensaje que acompaña la cotización (checklist v3,
      // R-24): pares = el de siempre (A), impares = el corto (B). Queda medible
      // en `metadata.variante` de la pieza de la cotización.
      await sql`
        update messages set metadata = coalesce(metadata, '{}'::jsonb) || ${sql.json({ variante: varianteDelMensaje })}
        where id = (
          select id from messages
          where conversation_id = ${ctx.conversation.id} and cycle = ${ctx.conversation.current_cycle}
            and metadata->>'piece' = 'quote' and metadata->>'quoteNumber' = ${quote.number}
          order by id desc limit 1
        )
      `.catch((error) => console.warn("⚠️ No se pudo anotar la variante de la cotización:", error));
      return JSON.stringify({
        enviada: true,
        variante: varianteDelMensaje,
        numero: quote.number,
        subtotal: quote.subtotal,
        iva: quote.tax,
        total_con_iva: quote.total,
        numero_venta: saleNumber,
        ...(stockCorto ? stockCortoParaElVendedor(stockCorto) : {}),
        mensaje_para_enviar: composeBlocks(
          [
            // Con la foto enviada, aquí no va NADA de la cotización: la pieza ya
            // la muestra. Ver `textoDeLaCotizacion`.
            textoDeLaCotizacion(
              await soloLaFoto(visual.ok),
              { product, quantity: items[0].cantidad },
              nombre_cliente,
              descuentoAplicado
                ? {
                    amount: descuentoAplicado.amount,
                    finalTotal: quote.total,
                    condition: descuentoAplicado.condition,
                    expiresAt: descuentoAplicado.expiresAt,
                  }
                : undefined,
              preciosFirmados,
            ),
            avisoCantidad,
            avisoStock,
            avisoJuego,
          ].filter(Boolean).join("\n\n"),
          // Misma regla que el turno de opciones (P-07): la pieza de la
          // cotización ya trae la franja INCLUYE resaltada. Sin este candado,
          // quitar el texto de las opciones solo MUDABA la duplicación un
          // turno: el candado por contenido de buildBenefitsBlockOnce nunca
          // se ponía y el bloque reaparecía en texto junto a esta imagen.
          // Con el encabezado del negocio (Santo Domingo) el INCLUYE escrito va
          // AQUÍ, una vez por ciclo: salió del turno de las opciones (auditoría 9-dic).
          debeLlevarIncluyeEnTexto(visual.ok, requestsBenefitsAgain(ctx.currentUserText)) || Boolean(politica.encabezadoDelIncluye)
            ? await buildBenefitsBlockOnce(
                ctx.conversation.id,
                ctx.conversation.current_cycle,
                { brands: [product.brand], quantity: items[0].cantidad },
                requestsBenefitsAgain(ctx.currentUserText),
              )
            : null,
          // El cierre va en DOS mensajes cuando todavía no eligió local: los
          // links en uno y la pregunta sola en el siguiente (Joaquín, 26-ago —
          // ver `buildStoreChoiceBlocks`). Con el local ya elegido no hay nada
          // que preguntar ahí y queda un solo bloque: el día, con la cifra del
          // descuento.
          ...(sinVisita
            ? cierreSinVisita(sinVisita)
            // Checklist v3, R-24: a los teléfonos impares, el cierre corto.
            : varianteDelMensaje === "B"
            ? [cierreCortoDeLaCotizacion({ localElegido: localDeLaVisita })]
            : localDeLaVisita
            ? [buildVisitPlanQuestion({
                conDescuentoAutorizado: Boolean(descuentoAplicado),
                locales: business.stores.map((store) => store.name),
                localElegido: localDeLaVisita,
                ahorro: ahorroDeLaCotizacion(quote.lines),
              })]
            : [cierre.ubicaciones, cierre.pregunta]),
        ),
        regla: [
          sinVisita
            ? `Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. La cotización ya fue enviada y ${politica.asesorEnReglas} ya fue notificado. ${sinVisita === "compra_a_distancia" ? "El cliente compra a distancia (paga por este medio y quiere envío)" : `El cliente está fuera de ${negocio.ciudad}`}: NO le preguntes a qué local va ni qué día pasa, y NO mandes mapas. ${politica.vendeADistancia ? "Pago y envío los coordina el asesor." : "El envío NO está confirmado: no lo prometas; el asesor le dice si se puede."}`
            : localDeLaVisita
            ? `Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. La cotización ya fue enviada y ${politica.asesorEnReglas} ya fue notificado. ${localElegido ? `El cliente YA eligió local (${localElegido})` : `Hay un solo local (${localDeLaVisita})`}: NO le preguntes a cuál local va. Tu objetivo es UNO: que diga qué día viene. No cierres ningún turno sin esa pregunta hasta tener la respuesta.`
            : `Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos: son mensajes distintos a propósito y juntarlos arruina el cierre. La cotización ya fue enviada y ${politica.asesorEnReglas} ya fue notificado. En ESTE turno tu objetivo es UNO SOLO: que el cliente diga a cuál local le queda mejor ir. NO le preguntes todavía qué día viene — eso se le pregunta recién cuando haya elegido local, y ahí va con el monto del descuento.`,
          stockCorto
            ? `Hoy hay ${stockCorto.stock_hoy} de esa llanta y el cliente pidió ${stockCorto.solicitadas}: el aviso ya va en mensaje_para_enviar. NO prometas las que faltan ni des fecha de llegada — el resto lo confirma el asesor.`
            : null,
        ].filter(Boolean).join(" "),
      });
    },
  });

  const reenviarCotizacion = defineTool({
    name: "reenviar_cotizacion",
    description:
      "Reenvía la imagen de la última cotización cuando el cliente la pide otra vez o dice que no le llegó. No crea otro número ni recalcula precios.",
    schema: z.object({}),
    run: async () => {
      // LAS OPCIONES NO SON LA COTIZACIÓN (12-sep, conv 3, 17:21): a «dejeme ver
      // las opciones otra vez» el modelo llamó esta herramienta y llegó la
      // cotización. La lámina la reenvía `services/reenviarOpciones.ts`.
      if (pideOpcionesNoCotizacion(ctx.currentUserText ?? "")) {
        return JSON.stringify({
          error: "pidio_las_opciones",
          regla: "El cliente pidió ver las OPCIONES, no la cotización: NO reenvíes la cotización. Vuelve a mandar la lámina con preparar_opciones usando los mismos códigos de la última lámina.",
        });
      }
      const message = await resendLatestQuoteImage(ctx.conversation.id, ctx.customerPhone).catch((error) => {
        console.error("❌ No se pudo reenviar la cotización:", error);
        return null;
      });
      if (!message) return JSON.stringify({ error: "No existe una cotización previa que se pueda reenviar." });

      /**
       * La pieza que se reenvía dice «4 unidades cotizadas» — y si hoy hay 3,
       * el reenvío estaba volviendo a prometer las 4 sin una palabra (conv
       * 11061, 26-ago: el aviso salió a las 12:04:11 y el reenvío de las
       * 12:04:46 lo tapó). El recordatorio va HORNEADO en el texto porque este
       * turno sale verbatim y el modelo no tiene dónde agregarlo.
       */
      const corto = await faltanteDeLaCotizacionVigente(ctx.conversation.id, ctx.conversation.current_cycle);
      return JSON.stringify({
        enviada: true,
        mensaje_para_enviar: corto
          ? `${message}\n---\n${recordatorioStockCorto(corto.stockHoy, corto.cantidad)}`
          : message,
        ...(corto ? { stock_insuficiente: { stock_hoy: corto.stockHoy, solicitadas: corto.cantidad } } : {}),
      });
    },
  });

  const localMasCercano = defineTool({
    name: "local_mas_cercano",
    description:
      "Usa una ubicación compartida (lat/lng) o un sector conocido para elegir el local más cercano. Nunca inventes coordenadas ni distancias.",
    schema: z.object({
      lat: z.number().nullable().default(null),
      lng: z.number().nullable().default(null),
      sector: z.string().nullable().default(null),
    }),
    run: async ({ lat, lng, sector }) => {
      const [saved] = await sql<{
        nearest_store: string | null;
        location_label: string | null;
        visit_date: Date | null;
        customer_commitment: string | null;
      }[]>`select nearest_store, location_label, visit_date, customer_commitment from conversations where id=${ctx.conversation.id}`;
      const visitKnown = Boolean(saved?.visit_date || saved?.customer_commitment);
      const currentMessageChangesLocation = HABLA_DE_UBICACION.test(ctx.currentUserText);
      // Si el cliente acaba de contestar la fecha, no vuelvas a dibujar todo
      // el local ni a preguntar lo mismo. Esto cubre también un Kanban atrasado.
      if (saved?.nearest_store && visitKnown && !currentMessageChangesLocation) {
        const plan = saved.customer_commitment?.trim() || "la fecha indicada";
        return JSON.stringify({
          local: saved.nearest_store,
          mensaje_para_enviar: `Perfecto: *${plan} en ${saved.nearest_store}*. Ya quedó registrado para el asesor.\n\n${PREGUNTA_DE_CIERRE}`,
          regla: "Responde exactamente con mensaje_para_enviar. No repitas dirección, descuento, local ni fecha.",
        });
      }
      if (saved?.nearest_store && saved.location_label?.startsWith("Local elegido explícitamente")) {
        const explicit = business.stores.find((store) => store.name === saved.nearest_store);
        if (explicit) {
          // El cliente ya eligió: va SOLO su mapa —el otro reabre una decisión
          // tomada— y va SIEMPRE, sin el candado de «una vez por conversación».
          // Desde que la pregunta de visita lleva los links pegados (25-ago),
          // ese candado se gastaba antes y dejaba justo a este turno sin mapa:
          // el peor sitio para perderlo, porque es el turno en el que el cliente
          // decide a dónde va. Una línea con un link no es un parrafote.
          const mapas = buildStoreLinksBlock(explicit.name, { soloDestacado: true });
          return JSON.stringify({
            local: explicit.name,
            maps: explicit.mapsUrl ?? null,
            // Un solo bloque, con la pregunta al final. Si el mapa sale como
            // mensaje aparte queda él de último saliente y `preguntamosElDia`
            // ya no reconoce el «el viernes» que llega en el turno siguiente.
            mensaje_para_enviar: [
              visitKnown
                ? `Perfecto, queda confirmado *${explicit.name}*. Ya registré también cuándo viene; no necesita repetir esos datos.`
                : `Perfecto, queda confirmado *${explicit.name}*.`,
              mapas,
              visitKnown ? "" : "¿Qué día puede pasar? 📅",
            ].filter(Boolean).join("\n"),
            regla: visitKnown
              ? "Responde exactamente con mensaje_para_enviar. No vuelvas a preguntar local ni fecha."
              : "Responde exactamente con mensaje_para_enviar, con el link de Maps incluido, y pregunta únicamente la fecha.",
          });
        }
      }
      // EL LOCAL SE ELIGE CON UNA UBICACIÓN DEL CLIENTE (12-sep, conv 3, 17:17).
      // A «La promoción del 25% q son 103$.64 menos» el modelo llamó esta
      // herramienta con una ubicación que nadie dio, y salió «El local
      // recomendado es Depot Tire Cumbayá». Ver `ubicacionDadaPorElCliente`.
      if (lat != null || lng != null || sector) {
        const entrantesDeUbicacion = await sql<{ content: string }[]>`
          select content from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and direction='inbound' ${soloLoDelTurno()}
          order by created_at desc limit 12
        `;
        if (!ubicacionDadaPorElCliente({
          textos: [ctx.currentUserText, ...entrantesDeUbicacion.map((m) => m.content)],
          sector, lat, lng,
        })) {
          return JSON.stringify({
            error: "ubicacion_no_dada",
            regla: "El cliente NO compartió su ubicación ni nombró un sector en esta conversación: no elijas local por él. Contesta exactamente lo que escribió en su último mensaje; si hace falta el local, pregúntale a cuál de los dos le queda mejor ir.",
          });
        }
      }
      const resolved = lat != null && lng != null ? { lat, lng, label: "ubicación compartida" } : sector ? resolveSector(sector) : null;
      // No saber de qué sector escribe NO es un callejón sin salida.
      //
      // Antes esta rama devolvía un error que mandaba a pedir el pin de
      // WhatsApp, y ahí se quedaba el hilo: «la gente se queda sin ubicación
      // porque el bot espera el pin» (Joaquín, 25-ago). El cliente no necesita
      // que adivinemos su sector para elegir local — necesita ver los dos y
      // decidir. Así que los links salen igual y el pin baja a ofrecimiento.
      if (!resolved) {
        // La pregunta es la de siempre —día Y local, con los dos mapas pegados—
        // y no una inventada aquí. Importa por lo que pasa DESPUÉS: a este
        // mensaje el cliente contesta «al sur por favor el viernes», y esos dos
        // hechos solo se registran si nuestro último mensaje puso los dos
        // locales sobre la mesa (`preguntamosElLocal`) y preguntó el día
        // (`preguntamosElDia`). El «¿de qué sector nos escribe?» que salía antes
        // no cumplía ninguna de las dos: por eso el seguimiento volvía a
        // preguntar el lugar que el cliente ya había dicho.
        const sale = await latestSaleNumber(ctx.conversation.id);
        const descuentoVivo = Boolean(await getActiveDiscountOffer(ctx.conversation.id));
        return JSON.stringify({
          local: null,
          sector_reconocido: false,
          mensaje_para_enviar: [
            buildVisitPlanQuestion({
              conDescuentoAutorizado: descuentoVivo,
              locales: business.stores.map((store) => store.name),
              conCotizacion: Boolean(sale),
            }),
            // Con un solo local no hay «cuál le queda más cerca».
            hayQueElegirLocal ? "Si prefiere, compárteme su ubicación de WhatsApp y le digo cuál le queda más cerca. 📲" : "",
          ].filter(Boolean).join("\n"),
          regla:
            "Responde exactamente con mensaje_para_enviar. PROHIBIDO condicionar los links a que el cliente mande el pin o diga su sector: los mapas ya van en el mensaje. El pin es opcional y solo sirve si él pide que le digamos cuál le queda más cerca.",
        });
      }
      const { store, distanceKm } = nearestStore(business.stores, resolved.lat, resolved.lng);
      await updateConversationFacts(ctx.conversation.id, {
        locationLabel: resolved.label,
        nearestStore: store.name,
      });
      await setStage(ctx.conversation.id, "seguimiento_venta", {
        actor: "customer",
        reason: "Cliente compartió ubicación después de cotizar",
      });
      const sale = await latestSaleNumber(ctx.conversation.id);
      const descuentoVivo = Boolean(await getActiveDiscountOffer(ctx.conversation.id));
      const horario = storeSchedule(store.name, ctx.storeHours);
      // La ubicación quedó resuelta: va el mapa del local recomendado, solo ese
      // y sin candado. Es LA respuesta de este turno —el cliente acaba de decir
      // dónde está— y perderlo porque los links ya salieron con la pregunta de
      // visita sería dejarlo justo donde empezó esta corrección.
      const mapas = buildStoreLinksBlock(store.name, { soloDestacado: true });
      return JSON.stringify({
        local: store.name,
        distancia_km: distanceKm,
        maps: store.mapsUrl ?? null,
        horario,
        ubicacion_cliente: resolved.label,
        distancia_es_aproximada: sector != null,
        numero_venta: sale,
        // Todo en UN bloque y la pregunta por el día al final: con el mapa como
        // mensaje aparte, el último saliente dejaba de contener la pregunta y
        // `preguntamosElDia` ya no entendía el «el viernes» de la respuesta.
        mensaje_para_enviar: [
          // Con un solo local no hay nada que «recomendar»: es el nuestro.
          hayQueElegirLocal ? `📍 El local recomendado es *${store.name}*.` : "Aquí queda nuestro local:",
          mapas,
          `🕐 ${horario}`,
          sale ? `🔖 Al llegar, indica tu número de venta *${sale}* para ubicar tu cotización.` : "",
          // Sin esta línea el turno terminaba en "te esperamos": cortés y sin
          // fecha. La ubicación es el mejor momento para pedir el día porque el
          // cliente acaba de decidir a dónde va.
          visitKnown
            ? `✅ Visita registrada: ${saved?.customer_commitment?.trim() || "fecha confirmada"}.`
            : buildVisitDayQuestion(descuentoVivo, Boolean(sale)),
        ].filter(Boolean).join("\n"),
        regla: visitKnown
          ? "Responde exactamente con mensaje_para_enviar. La visita ya está registrada: no preguntes otra vez el día ni repitas el argumento del descuento."
          : "Responde exactamente con mensaje_para_enviar, incluida la pregunta por el día. Ya tienes el local: pide únicamente la fecha.",
      });
    },
  });

  /**
   * La ubicación se manda, no se cuenta.
   *
   * Antes no existía: el modelo tenía las direcciones en el prompt y, cuando el
   * cliente pedía «la ubicación por este medio», contestaba escribiéndolas —dos
   * locales, calle y referencia, en un párrafo que no lleva a nadie a ninguna
   * parte y que encima se repetía cada vez que se hablaba de la visita. Ahora
   * las direcciones NO están en el prompt (ver agent/prompts.ts) y este es el
   * único camino para responder dónde queda un local: el link de Maps.
   *
   * Y aprovecha el turno: si todavía falta el día o el local, la pregunta va
   * pegada al link, que es justo cuando el cliente está decidiendo a dónde va.
   */
  const ubicacionLocales = defineTool({
    name: "ubicacion_locales",
    description:
      "Manda la ubicación de los locales como link de Google Maps. Úsala SIEMPRE que el cliente pregunte dónde quedan, pida la dirección, el mapa, cómo llegar o que le compartas la ubicación. La dirección NUNCA se escribe con palabras: se manda este link.",
    schema: z.object({
      local: z
        .enum(NOMBRES_DE_LOCAL)
        .nullable()
        .default(null)
        .describe(
          "El local por el que preguntó. null si preguntó en general o todavía no elige: ahí van todos los links y la pregunta por cuál le queda mejor.",
        ),
    }),
    run: async ({ local }) => {
      const [saved] = await sql<{
        nearest_store: string | null;
        visit_date: Date | null;
        customer_commitment: string | null;
        has_quote: boolean;
      }[]>`
        select c.nearest_store, c.visit_date, c.customer_commitment,
          exists(select 1 from quotes q where q.conversation_id=c.id and q.cycle=c.current_cycle) as has_quote
        from conversations c where c.id=${ctx.conversation.id}
      `;
      // La zona que el cliente dijo en ESTE mensaje elige el local: no se le
      // vuelve a preguntar. Ver `localPorLaZonaDicha`.
      // La zona escrita por el cliente manda sobre el parámetro del modelo.
      // Conv 22531: «Norte de Quito» llegó con local=Quito Sur y saltó la
      // resolución determinística. Si hay zona inequívoca, ella decide.
      const porZona = !saved?.nearest_store
        ? localPorLaZonaDicha(business.stores, ctx.currentUserText)
        : null;
      if (porZona) {
        await updateConversationFacts(ctx.conversation.id, { nearestStore: porZona.name });
        console.log(`📍 Conv ${ctx.conversation.id}: el cliente dijo su zona; local ${porZona.name}.`);
      }
      // Con un solo local, ese es el elegido aunque nadie lo haya guardado: sin
      // esto, una visita ya registrada volvía a preguntar el día.
      const elegido = saved?.nearest_store ?? porZona?.name ?? local
        ?? (hayQueElegirLocal ? null : business.stores[0]?.name ?? null);
      const mapas = hayQueElegirLocal
        ? buildStoreLinksBlock(elegido, { soloDestacado: Boolean(elegido) })
        : ubicacionDelLocalUnico();
      if (!mapas) {
        return JSON.stringify({
          error: "No hay links de Maps configurados. Ofrece pasar la ubicación con un asesor.",
        });
      }
      const visita = saved?.customer_commitment?.trim() || null;
      const conCotizacion = Boolean(saved?.has_quote);
      const visitaCerrada = Boolean(elegido && (saved?.visit_date || visita));
      const descuentoVivo = Boolean(await getActiveDiscountOffer(ctx.conversation.id));
      // El día sale de `visit_date`, no de la frase guardada: «mañana» dicho
      // el viernes se repetía el sábado como «Le esperamos mañana» (6145).
      const cuandoLeEsperamos = saved?.visit_date
        ? esElDiaDeLaVisita(saved.visit_date, new Date())
          ? "*hoy*"
          : `el *${etiquetaVisita(saved.visit_date, null)}*`
        : visita ?? "el día que quedamos";
      if (!visitaCerrada && elegido && conCotizacion && !descuentoVivo) {
        await anotarExposicion("motivo_dia", ctx.conversation.id, ctx.customerPhone);
      }
      const cierre = visitaCerrada
        ? `Le esperamos ${cuandoLeEsperamos} en *${elegido}*. 🏁`
        : buildVisitPlanQuestion({
            conDescuentoAutorizado: descuentoVivo,
            locales: business.stores.map((store) => store.name),
            localElegido: elegido,
            conCotizacion,
            // Aquí el mapa ES la respuesta —el cliente preguntó dónde quedan—,
            // así que va arriba, en su propio bloque, y la pregunta cierra.
            // Sin este `false` los links saldrían dos veces en el mismo turno.
            enlaces: false,
          });
      return JSON.stringify({
        local: elegido,
        visita_registrada: visitaCerrada,
        mensaje_para_enviar: composeBlocks(mapas, cierre),
        regla: visitaCerrada
          ? "Responde exactamente con mensaje_para_enviar. Ya tienes local y día: no los vuelvas a preguntar y NO escribas la dirección en texto."
          : "Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. NUNCA escribas la dirección, la calle ni referencias de cómo llegar: el link ya lo hace. Y NUNCA condiciones los mapas a que el cliente diga su sector o mande el pin — ya van en el mensaje.",
      });
    },
  });

  /**
   * EL BOT ESCRIBE LO QUE PROMETE.
   *
   * Hasta el 26-ago la fecha de visita solo entraba por una regex que corría
   * ANTES del modelo, sobre el texto crudo del cliente. El 24-ago un cliente
   * escribió «X eso el juebes»: el modelo entendió y contestó «Listo, jueves de
   * 4 a 5 pm», la regex no reconoció el typo, y la visita no existió para
   * nadie. Sin `visit_date` no hubo aviso al asesor, no salió el cupón, y el
   * portón `visita_agendada` dejó pasar dos seguimientos preguntándole otra vez
   * qué día venía.
   *
   * La regex ahora tolera faltas (ver `diasEnEspanol`), pero el arreglo de
   * fondo es este: si el bot lo dice, el bot lo escribe. Ninguna promesa del
   * chat puede depender de que una expresión regular haya adivinado igual que
   * el modelo.
   */
  const agendarVisita = defineTool({
    name: "agendar_visita",
    description:
      "Registra el día (y la hora, si la dijo) en que el cliente confirmó que va a pasar por el local. Llámala SIEMPRE en el mismo turno en que el cliente confirma, cambia o precisa su visita — aunque lo escriba con faltas («el juebes», «savado»), aunque solo dé la hora, y aunque tú ya lo hayas confirmado en palabras. Sin esta llamada el asesor no se entera, no sale el cupón, y el bot le vuelve a preguntar el día que acaba de darte.",
    schema: z.object({
      dia: z
        .string()
        .describe(
          "El día tal como lo entendiste: «jueves», «mañana», «pasado mañana», «hoy», «esta semana», o una fecha «2026-08-27». Si el cliente dio la hora pero todavía no el día, manda cadena vacía.",
        ),
      franja: z
        .string()
        .nullable()
        .default(null)
        .describe("La hora que dijo, en sus palabras: «de 4 a 5 pm», «en la tarde», «a las 9». null si no dijo hora."),
      local: z
        .enum(NOMBRES_DE_LOCAL)
        .nullable()
        .default(null)
        .describe("El local al que va, si ya lo eligió en esta conversación. null si todavía no lo dijo."),
    }),
    run: async ({ dia, franja, local }) => {
      // DÓNDE VA A ESTAR NO ES CUÁNDO VIENE (simulador, 12-sep). A «Yo el lunes
      // voy a estar en quito» el modelo llamó esta herramienta, se anotó una
      // visita sin llanta ni cotización y el asesor recibió el aviso.
      // «ESTOY. DE QUITTO» (F-06, 1142): contestando el día, dice que está en otra
      // ciudad. No es una visita: lo mismo que la puerta del pipeline. Solo Competimotor.
      if (politica.casosSueltosF06 && dondeEstaElCliente(ctx.currentUserText)?.estado === "fuera") {
        return JSON.stringify({
          error: "no_es_visita",
          regla: `El cliente dijo que está en OTRA CIUDAD, no que viene al local: NO registres visita ni digas que le esperas. Explícale el envío: ${politica.envioAlClienteDeOtraCiudad ?? "un asesor le coordina pago y envío"}`,
        });
      }
      if (esSoloPresenciaEnLaCiudad(ctx.currentUserText)) {
        return JSON.stringify({
          error: "no_es_visita",
          regla: "El cliente dijo DÓNDE va a estar, no que viene al local: NO registres visita ni le digas que queda agendado o que avisaste al asesor. Sigue la venta donde estaba (medida, opciones o cotización); si ya tiene cotización, pregúntale si ese día puede pasar por el local.",
        });
      }
      // UN SOLO LECTOR DE FECHAS (familia 6, 20-oct). La frase del cliente
      // manda sobre el `dia` que pasó el modelo: en 29358 el cliente dijo «el
      // próximo sábado» un sábado, el modelo mandó «sábado 31 de octubre» y se
      // registró el 31 mientras el pipeline leía el 24. Y lo que no es visita
      // —el texto de una foto, «mañana le paso el dato»— no se agenda aunque
      // el modelo lo pida (27485, 30131). Ver domain/fechaDeVisita.ts.
      const ahora = new Date();
      const lectura = fechaParaAgendar({
        dia, textoDelCliente: ctx.currentUserText, ahora, respondiendoAlDia: ctx.respondiendoAlDia ?? false,
      });
      if (lectura.noEsVisita) {
        console.log(`📅 Conv ${ctx.conversation.id}: agendar_visita rechazada (${lectura.noEsVisita}).`);
        return JSON.stringify({
          error: "no_es_visita",
          motivo: lectura.noEsVisita,
          regla: lectura.noEsVisita === "pide_otro_dia"
            ? "El cliente quiere CAMBIAR el día de su visita pero no dijo a cuál: NO registres visita ni le digas que le esperas. Dile que no hay problema y pregúntale qué día le queda mejor."
            : lectura.noEsVisita === "envia_informacion"
            ? "El cliente dijo que te MANDA un dato (la medida, una foto), no que viene al local: NO registres visita ni digas que le esperas o que avisaste al asesor. Agradécele y dile que quedas pendiente de ese dato."
            : "Esa fecha salió del texto de una FOTO, no de lo que dijo el cliente: NO registres visita. Sigue la venta donde estaba.",
        });
      }
      const fecha = lectura.fecha;
      const franjaTexto = franja?.trim() || lectura.franja?.trim() || null;
      // La hora que resuelva el texto del cliente manda sobre el relleno del
      // día: «jueves de 4 a 5» es el jueves a las 16:00, no a las 10:00.
      const franjaLeida = franjaTexto ? franjaHoraria(franjaTexto) : null;
      const hora = franjaLeida?.hora ?? null;
      const conHora = fecha && hora !== null
        ? new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate(), hora + 5, franjaLeida?.minutos ?? 0, 0))
        : fecha;
      const etiquetaFranja = franjaTexto ? franjaHoraria(franjaTexto)?.etiqueta ?? franjaTexto : null;

      if (!conHora && !etiquetaFranja) {
        return JSON.stringify({
          error: "No entendí qué día ni a qué hora viene. Pregúntale el día concreto antes de registrar nada.",
        });
      }
      // UN DÍA CERRADO NO SE AGENDA (Sprint Final, 26-oct, simulador): con
      // domingo cerrado en Ajustes el bot escribió «los domingos estamos
      // cerrados» y en el mismo turno registró la visita del domingo y avisó
      // al asesor; el Guardián corrigió el texto, pero la fecha quedó guardada.
      // Se decide con el horario real del local elegido (o de cualquiera si
      // aún no eligió), y se le propone el siguiente día que sí abre.
      if (conHora) {
        const hours = await getStoreHours();
        const [guardadoAntes] = await sql<{ nearest_store: string | null }[]>`
          select nearest_store from conversations where id=${ctx.conversation.id}
        `;
        const nombreLocal = local ?? guardadoAntes?.nearest_store ?? null;
        const clave = nombreLocal ? localPorNombre(negocio, nombreLocal)?.claveHorario ?? null : null;
        if (!localAbre(hours, clave, conHora)) {
          const siguiente = siguienteDiaAbierto(hours, clave, conHora);
          // Con la fecha: en un feriado «el viernes está cerrado» se leía como todos los viernes.
          const diaCerrado = conHora.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil", weekday: "long", day: "numeric", month: "long" });
          const diaSugerido = siguiente
            ? siguiente.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil", weekday: "long", day: "numeric", month: "long" })
            : null;
          console.log(`📅 Conv ${ctx.conversation.id}: agendar_visita rechazada (local cerrado el ${diaCerrado}).`);
          // Cierre de una fecha y no de todos los viernes: se dice por qué, y sin
          // el horario de la semana, que lo contradice («cerrado el viernes…
          // atienden lunes a viernes», simulador 24-dic).
          const motivo = motivoDelCierreEspecial(hours, clave, conHora);
          const comoDecirlo = motivo === null
            ? "Dile que ese día no atienden, da el horario del local y pregúntale"
            : `Es un cierre SOLO de esa fecha${motivo ? ` (${motivo})` : ""}: dile que ese día cierran${motivo ? " por ese motivo" : ""}, sin dar el horario de la semana, y pregúntale`;
          return JSON.stringify({
            error: "dia_cerrado",
            regla: `Ese día (${diaCerrado}) ${nombreLocal ?? "el local"} está CERRADO: NO quedó registrada la visita ni se avisó al asesor. ${comoDecirlo} si puede pasar ${diaSugerido ? `el ${diaSugerido}` : "otro día que atiendan"}.`,
          });
        }
        // LA HORA TAMBIÉN (simulador Competimotor 18-nov, CM20): sábado 5:30 pm
        // con el local abierto hasta las 16:00 quedaba registrado.
        // La hora exacta puede venir en la franja que pasó el modelo («5:30 pm»)
        // o solo en el texto del cliente (y de ahí salió la hora de `fecha`).
        const horaDicha = [franjaLeida?.etiqueta, franjaHoraria(ctx.currentUserText ?? "")?.etiqueta].find((e) => esHoraExacta(e));
        if (horaDicha && !localAtiendeALaHora(hours, clave, conHora)) {
          console.log(`📅 Conv ${ctx.conversation.id}: agendar_visita rechazada (${horaDicha}, fuera del horario).`);
          return JSON.stringify({
            error: "hora_fuera_de_horario",
            regla: `A esa hora (${horaDicha}) ${nombreLocal ?? "el local"} NO atiende: NO quedó registrada la visita ni se avisó al asesor. Dile el horario de ese día y pregúntale si puede llegar antes del cierre u otro día.`,
          });
        }
      }
      if (local) await setExplicitStore(ctx.conversation.id, local);
      // Por `registrarCompromisoDeVisita` y no por `updateConversationFacts`:
      // si el cliente dio la hora un turno antes, esa hora se pega a este día.
      const registrado = await registrarCompromisoDeVisita(ctx.conversation.id, {
        // La frase del cliente, no las palabras del modelo: es el hecho que
        // queda junto a la fecha leída (y lo que lee el aviso al asesor).
        texto: lectura.texto || [dia.trim(), franjaTexto].filter(Boolean).join(" ").slice(0, 180),
        visitDate: conHora,
        visitTimeLabel: etiquetaFranja,
      });

      const [guardado] = await sql<{ nearest_store: string | null }[]>`
        select nearest_store from conversations where id=${ctx.conversation.id}
      `;
      const localFinal = local ?? guardado?.nearest_store ?? null;

      // Los dos efectos que el 24-ago no ocurrieron. Van con `await` porque el
      // cupón se anexa al mensaje, y el aviso al asesor es justamente lo que
      // convierte esta llamada en algo más que una fila en una tabla.
      await avisarVisitaComprometida({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        texto: ctx.currentUserText.trim().slice(0, 200) || dia,
        visitDate: registrado.visitDate,
        visitTimeLabel: registrado.visitTimeLabel,
      }).catch((error) => console.error("⚠️ No se pudo avisar la visita:", error));
      // Solo con día: «de 4 a 5» todavía no es una visita confirmada. El ticket
      // con QR NO va en este mensaje: lo manda quien envía la respuesta del turno
      // (`enviarTicketDeCupon`), así llega después de «Listo, le esperamos».
      if (registrado.visitDate) {
        await emitirCuponDeConfirmacion({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          motivo: "visita",
        }).catch(() => null);
      }

      // Los seguimientos vigentes se planearon contra un estado que ya cambió:
      // se rehacen para que salgan confirmando la visita, no preguntándola.
      await cancelPendingFollowUps(ctx.conversation.id, "visita_registrada", ctx.conversation.current_cycle)
        .catch(() => undefined);
      await scheduleConversationFollowUps(ctx.conversation.id, ahora).catch(() => undefined);

      const cuando = registrado.visitDate
        ? etiquetaVisita(registrado.visitDate, registrado.visitTimeLabel)
        : `${registrado.visitTimeLabel} (falta el día)`;
      const confirmacion = registrado.visitDate
        ? `Listo, le esperamos el *${cuando}*${localFinal ? ` en *${localFinal}*` : ""}. Queda avisado el asesor 🤝`
        : `Anotado *${registrado.visitTimeLabel}*${localFinal ? ` en *${localFinal}*` : ""}. ¿Qué día sería?`;
      const bloques = [confirmacion];

      return JSON.stringify({
        visita_registrada: Boolean(registrado.visitDate),
        cuando,
        local: localFinal,
        mensaje_para_enviar: composeBlocks(...bloques),
        regla: registrado.visitDate
          ? "Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. La visita YA está registrada: no vuelvas a preguntar el día ni el local."
          : "Responde exactamente con mensaje_para_enviar: tienes la hora pero te falta el día, y es lo único que debes pedir.",
      });
    },
  });

  const notificarVendedor = defineTool({
    name: "notificar_vendedor",
    description:
      "Alerta al vendedor humano por WhatsApp. Úsala cuando el cliente confirme compra/reserva, pida hablar con una persona, pida despacho a una ciudad sin local, o tenga un caso que no puedas resolver. Incluye un resumen accionable: qué llanta, cuántas, a qué precio, y qué necesita el cliente.",
    schema: z.object({
      motivo: z
        .enum(["compra", "pide_humano", "envio_fuera_de_cobertura", "caso_sin_resolver"])
        .describe(
          "Por qué escalas: compra = confirmó que compra o reserva y va a un local; pide_humano = pidió hablar con una persona; envio_fuera_de_cobertura = pide despacho a una ciudad donde no hay local; caso_sin_resolver = cualquier otra cosa que no puedas responder",
        ),
      resumen: z
        .string()
        .describe("Resumen para el vendedor: producto, cantidad, total, estado del cliente"),
    }),
    run: async ({ motivo, resumen }) => {
      const [facts] = await sql<{ location_label: string | null; nearest_store: string | null }[]>`
        select location_label, nearest_store from conversations where id = ${ctx.conversation.id}
      `;
      const ubicacion = facts?.location_label ?? null;
      const local = facts?.nearest_store ?? null;

      // La ubicación y el local solo son requisito para COORDINAR una visita:
      // sin ellos el asesor no sabe a qué tienda ir a esperar al cliente. Para
      // escalar NO son requisito, y exigirlos era el bug: el 8-ago un cliente de
      // Yantzaza pidió despacho, nunca compartió pin —no hay local que
      // recomendarle— y la guarda dejó el aviso sin salir. Un caso que el bot no
      // puede resolver tiene que llegar a un humano aunque no sepamos dónde vive.
      if (motivo === "compra" && (!ubicacion || !local)) {
        return JSON.stringify({
          error:
            "Antes del handoff de compra necesitas la ubicación del cliente y el local recomendado. Pide ubicación y usa local_mas_cercano. Si el caso es otro (pide un humano, pide envío, no puedes resolverlo), vuelve a llamarme con el motivo correcto.",
        });
      }

      const plan = {
        compra: {
          eventType: "customer_ready_to_buy" as const,
          title: "Cliente listo para comprar",
          action: `Coordinar la compra en ${local}.`,
          alertAction: `Abrir la conversación de ${ctx.customerName ?? ctx.customerPhone} y coordinar la venta.`,
        },
        pide_humano: {
          eventType: "human_requested" as const,
          title: "Cliente pidió hablar con un asesor",
          action: "Abrir el ticket y responder personalmente dentro de la ventana de 24 horas.",
          alertAction: `Responder personalmente a ${ctx.customerName ?? ctx.customerPhone}: pidió un humano.`,
        },
        envio_fuera_de_cobertura: {
          eventType: "envio_fuera_de_cobertura" as const,
          title: "Cliente pide despacho fuera de cobertura",
          action:
            "Confirmarle si se puede despachar, a qué costo y en cuántos días. El bot ya le dijo que un asesor lo revisa.",
          alertAction:
            "Cotizar el envío o decirle que no se puede. El bot no tiene cómo resolverlo solo.",
        },
        caso_sin_resolver: {
          eventType: "caso_sin_resolver" as const,
          title: "Caso que el bot no puede resolver",
          action: "Abrir el ticket y contestarle personalmente.",
          alertAction: `Revisar la conversación de ${ctx.customerName ?? ctx.customerPhone}: el bot se quedó sin respuesta.`,
        },
      }[motivo];

      const dedupeKey = `${ctx.conversation.id}:${ctx.conversation.current_cycle}:${plan.eventType}`;
      const contexto = [
        ubicacion ? `Ubicación: ${ubicacion}.` : "Sin ubicación compartida.",
        local ? `Local: ${local}.` : "Sin local asignado.",
      ].join(" ");

      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: plan.eventType,
        priority: "high",
        summary: resumen.slice(0, 300),
        exactReason: contexto,
        suggestedAction: plan.alertAction,
        dedupeKey,
      });
      await notifyAdvisor({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        eventType: plan.eventType,
        dedupeKey,
        title: plan.title,
        reason: resumen.slice(0, 500),
        action: plan.action,
        details: [
          ubicacion ? `📍 ${ubicacion}` : "",
          local ? `🏬 ${local}` : "",
        ].filter(Boolean),
      });
      // Solo la compra confirmada mueve el kanban: escalar no es avanzar en el
      // embudo, y un cliente que pide envío puede seguir en "cotización enviada".
      if (motivo === "compra") {
        await setStage(ctx.conversation.id, "seguimiento_venta", {
          actor: "customer",
          reason: "Cliente confirmó interés/visita",
        });
      }
      return JSON.stringify({ notificado: true, motivo });
    },
  });

  return [
    buscarLlanta,
    buscarCatalogo,
    buscarPorAroYTipo,
    tiposDeLlanta,
    respaldoMarcas,
    guiaMedida,
    opcionesSinMedida,
    fitmentVehiculo,
    prepararOpciones,
    enviarComparacion,
    conAvisoDeLlantaDePedido(generarCotizacion, ctx),
    reenviarCotizacion,
    localMasCercano,
    ubicacionLocales,
    agendarVisita,
    notificarVendedor,
    // Las herramientas de aros SOLO existen si el catálogo trae aros (R-24):
    // Depot no las ve y su ruteo por aro queda idéntico.
    ...(arosDelCatalogo().length > 0 ? herramientasDeAros(ctx, defineTool) : []),
  ];
}

async function latestSaleNumber(conversationId: number): Promise<string | null> {
  const [row] = await sql<{ sale_number: string | null }[]>`
    select sale_number from quotes
    where conversation_id = ${conversationId}
      and cycle = (select current_cycle from conversations where id = ${conversationId})
    order by created_at desc limit 1
  `;
  return row?.sale_number ?? null;
}

function buildTechnicalGuidance(
  products: Array<{ brand: string; design: string }>,
  question: string,
): string {
  // Las 4 fichas del fabricante de tireKnowledge.ts primero; para el resto, la
  // ficha de conocimiento-modelos.json (17-nov). Antes, comparar dos A/T
  // devolvía «No tengo fichas técnicas verificadas» (c20987, c42061, c28369).
  const entries = products.map((product) => {
    const profile = getTirePatternProfile(product.brand, product.design);
    const ficha = fichaDeModelo(product.design);
    return {
      product,
      categoria: profile?.category ?? ficha?.tipo ?? null,
      linea: profile
        ? `${profile.category}; destaca en ${profile.strengths.join(", ")}.`
        : ficha ? `${ficha.tipo}. ${ficha.uso}` : null,
      offroad: profile ? /all-terrain|rugged|mud/.test(profile.category) : Boolean(ficha && /A\/T|R\/T|M\/T/.test(ficha.tipo)),
      mojado: profile ? profile.strengths.some((s) => /mojado|aquaplan/.test(s)) : Boolean(ficha && /mojado clase A|mojado B|lluvia/.test(ficha.datos + ficha.uso)),
    };
  }).filter((e) => e.linea);
  if (!entries.length) {
    return "ℹ️ No tengo fichas técnicas verificadas de estos diseños para recomendar uno por desempeño.";
  }
  const normalized = question.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const mountain = /montan|ripio|barro|destapad|off.?road|lastre|lodo|piedra/.test(normalized);
  const wet = /lluv|mojad|aquaplan/.test(normalized);
  const lines = ["🧭 *¿Cuál conviene más?*"];
  for (const e of entries) lines.push(`• *${e.product.brand} ${e.product.design}:* ${e.linea}`);
  if (mountain) {
    const allTerrain = entries.find((e) => e.offroad);
    lines.push(
      allTerrain
        ? `🏔️ Para ripio o camino sin asfaltar, *${allTerrain.product.brand} ${allTerrain.product.design}* es la opción diseñada para ese uso.`
        : "🏔️ Si hablas de carretera pavimentada con curvas o lluvia, prioriza agarre en mojado. Para ripio o barro, ninguna de estas opciones de carretera es A/T; conviene buscar otro diseño.",
    );
  } else if (wet) {
    const wetChoice = entries.find((e) => e.mojado);
    if (wetChoice) lines.push(`🌧️ Para lluvia, la ficha favorece a *${wetChoice.product.brand} ${wetChoice.product.design}*.`);
  }
  return lines.join("\n");
}

/**
 * La cantidad con que se hacen las cuentas de la promo en los resultados de
 * búsqueda: la que el CLIENTE dijo (este turno, la ficha o —con la ficha vacía— lo último
 * que dijo en el ciclo; ver `cantidadDelCliente`) y, si no hay, el juego completo.
 * Con un tope: una ficha sucia en 235 no se convierte en «118 × … + 117 × …».
 */
export async function cantidadDeLaFicha(
  ctx: { conversation: { id: number }; currentUserText?: string | null; mensajeCitado?: string | null },
): Promise<number> {
  // Fuera de la promo (diciembre, Mundillantas) la cuenta no existe: ni se consulta la base.
  if (!promocionVigente(politica.promocionDeTemporada)) return politica.juegoCompleto;
  const { cantidad } = await cantidadDelCliente(ctx.conversation.id, ctx.currentUserText, ctx.mensajeCitado);
  return cantidadParaLaCuenta(cantidad, politica.juegoCompleto);
}

/** Para `.map(...)`: el mismo `toolItem` con la cantidad ya resuelta. */
const toolItemDe = (cantidad: number) => (item: Parameters<typeof toolItem>[0]) => toolItem(item, cantidad);

export function toolItem(item: {
  code: string;
  brand: string;
  design: string;
  name?: string;
  sizeLabel: string | null;
  customerPriceWithTax?: number;
  minimumPriceWithTax?: number;
  stock: number;
  availability?: string;
  promocionDePrecio?: { nombre: string; vigenciaCorta: string; detalle?: string | null } | null;
  promocionPorCantidad?: PromocionPorCantidad;
  regalosDePromocion?: RegaloDePromocion[];
  preciosPorPago?: { tarjetaConIva: number; efectivoConIva: number };
}, cantidad: number = politica.juegoCompleto) {
  // El tipo (H/T, A/T, R/T…) no viene de Contífico: sale de la base que entregó
  // el cliente. Es lo que permite responder "quiero una R17 A/T".
  const tipo = tipoDeProducto(item.code, item.design, item.name);
  // BLACK FRIDAY: en Falken/Kenda con la promo aplicada NO existe un precio por
  // llanta (impares a lista, pares a lista × 0,4). Antes el vendedor recibía
  // `precio_hoy_con_iva` (el −25 %) y lo repetía como «$X c/u» (convs 39615 y
  // 40082, 7-nov: +$46 y +$38 contra el juego real). Con promo no se entregan
  // los dos precios sueltos: se entrega lo que se DICE (`precio_para_decir`).
  const dicho = item.minimumPriceWithTax
    ? precioDelProducto(politica.promocionDeTemporada,
        { brand: item.brand, minimumPriceWithTax: item.minimumPriceWithTax, customerPriceWithTax: item.customerPriceWithTax }, cantidad)
    : null;
  return {
    code: item.code,
    marca: item.brand,
    diseno: item.design,
    medida: item.sizeLabel ?? "Sin medida",
    tipo: tipo ?? undefined,
    // El uso de ESTE modelo, de su ficha. Si el cliente pregunta para qué sirve,
    // se contesta con esto y no con la definición genérica del tipo.
    uso_del_modelo: usoDelModelo(item.design) ?? undefined,
    escalon: politica.escalonPorPrecio ? ESCALON_POR_CODIGO.get(item.code) : etiquetaEscalon(item.brand, item.design),
    // Con la promo aplicada para esta cantidad: la cuenta (`precio_para_decir`) y el
    // precio por llanta SOLO rotulado como el de 1, 3 o 5 llantas. Sin promo (otra
    // marca, 1/3/5 llantas, promo apagada) el precio por llanta de siempre. La regla
    // «no existe un c/u» va UNA vez, en el playbook; no se repite en cada ítem.
    ...(dicho?.segunda
      ? {
          precio_para_decir: dicho.texto,
          [CAMPO_PRECIO_POR_LLANTA_SIN_PROMO]: item.minimumPriceWithTax,
        }
      : {
          precio_lista_con_iva: item.customerPriceWithTax,
          precio_hoy_con_iva: item.minimumPriceWithTax,
        }),
    // Precio especial por código (Black Friday de Competimotor, 20-nov): el de
    // hoy ya es el de la promo y el de lista el de siempre. Solo viaja si la
    // llanta lo lleva: el ítem de Depot queda idéntico.
    ...(item.promocionDePrecio
      ? { promocion: `${nombreConVigencia(item.promocionDePrecio)}${item.promocionDePrecio.detalle ? ` (${item.promocionDePrecio.detalle})` : ""}: precio_hoy_con_iva ya es el de la promoción` }
      : {}),
    // Promoción por cantidad del panel (4x3, precio por llanta 1-2-3-4, por
    // juego…): precio_hoy_con_iva es el precio NORMAL; la cotización aplica la
    // promo sola según cuántas lleve. Acá van la regla y la cifra de cada cantidad.
    ...(item.promocionPorCantidad
      ? { promocion_por_cantidad: `${hechoDePromocionPorCantidad(item.promocionPorCantidad, item.minimumPriceWithTax)}. Dísela al cliente con la cifra de SU cantidad; no inventes otra.` }
      : {}),
    ...(item.regalosDePromocion?.length
      ? { regalo_de_promocion: item.regalosDePromocion.map((r) => `${nombreConVigencia(r)}: ${r.texto}`).join(" · ") }
      : {}),
    // Cotiza con tarjeta (Competimotor): el precio de hoy ES el de tarjeta; en
    // efectivo o transferencia, este (nunca más caro que el de hoy).
    ...(politica.precioDeCotizacion === "tarjeta" && item.preciosPorPago && item.minimumPriceWithTax
      ? { precio_efectivo_o_transferencia_con_iva: Math.min(item.preciosPorPago.efectivoConIva, item.minimumPriceWithTax) }
      : {}),
    // Con stock único (Competimotor, F-01) el número no viaja: con «stock: 2» y
    // un juego de 4 el vendedor decía «no me sale en stock» (1331, simulador
    // 26-nov). «disponibilidad» ya dice si hay (con 1 basta) o no.
    ...(nombraElStockAlCliente() ? { stock: item.stock } : {}),
    disponibilidad: item.availability,
    // Las lonas viven en el nombre del fabricante («KR29 10PR TL») y se
    // preguntan seguido: tres clientes en la semana del 8 al 11-sep (convs
    // 16974, 18294, 18880) y las tres veces el bot dijo que no tenía el dato
    // mientras mostraba el producto que lo trae. Ver `domain/datosDelNegocio.ts`.
    // Y cuando el nombre no trae el «NPR», del índice de carga LT revisado a
    // mano (assets/conocimiento-modelos.json · lonas_por_codigo, 17-nov).
    lonas: lonasDelProducto(item.name) ?? lonasPorCodigo(item.code) ?? undefined,
  };
}

