/**
 * Loop del agente con OpenAI Chat Completions y function calling.
 * Ejecuta las tools locales y devuelve los resultados al modelo hasta obtener
 * una respuesta final para WhatsApp.
 */
import { detalleDeItems } from "../domain/detalleDeCotizacion.js";
import { textoDeLaFicha, type FichaDelCicloAnterior } from "../domain/fichaDelCicloAnterior.js";
import { leerFichaDelCicloAnterior } from "../services/fichaDelCicloAnterior.js";
import { cantidadValidaDeLaFicha } from "../domain/cantidadGrande.js";
import { obligacionDeMostrarEquivalentes } from "../domain/equivalentesPorMostrar.js";
import { opcionPorPosicion, posicionElegida } from "../domain/listaDeOpciones.js";
import { precioDeLaOpcionGuardada, type SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";
import { anuncioDeLaConversacion } from "../services/anuncio.js";
import OpenAI from "openai";
import { nuevoClienteOpenAI } from "./openaiCliente.js";
import { completarChat, marcaDelRespaldo, modeloQueAtendio, tokensEscritosEnCache, tokensEscritosEnCache1h } from "./chat.js";
import { esModeloClaude } from "./claudeCliente.js";
import { aroDadoPorElCliente, aroRespondido, medidaConfirmadaPorCliente } from "../domain/medidaConfirmada.js";
import { avisoRegistradoEnElCiclo } from "../services/avisoAlAsesor.js";
import { medidasDelMensaje, medidaSinConfirmar } from "../domain/medidaDelCliente.js";
import { esFalloDelProveedor } from "../domain/falloDelProveedor.js";
import { createBotAlert } from "../services/followUps.js";
import { reportarBotResponde, reportarFalloDelBot } from "../services/avisosASoporte.js";
import { eleccionDeLaVitrina, type OpcionDeVitrina } from "../domain/eleccionDeVitrina.js";
import { pideTelefono } from "../domain/ubicacionPedida.js";
import type { ChatCompletion, ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import { config } from "../config.js";
import {
  ofertaDeCotizacionAceptada,
  ofertaDeCotizacionVigenteAceptada,
  ofertaDeCotizarAceptada,
  ordenDeCotizarYa,
  recordatorioDeOfertaPendiente,
} from "../domain/ofertaAceptada.js";
import {
  aroPedido, marcaElegidaASecas, marcaPreguntada, ofrecioAsesor, ordenDeConsultarRespaldo, ordenDeCotizarLoPedido,
  ordenDeMostrarPorAro, ordenDeNombrarLaMarca, ordenDeNotificarHumano, ordenDeNotificarLoPrometido,
  ordenDeRecotizarCantidad, ordenDeResponderElEscalon, pidioCotizacionExplicita,
  pidioHumanoExplicito, preguntaTecnicaDeRespaldo,
} from "../domain/consultaConRespaldo.js";
import { esDeLaMarcaPedida } from "../domain/marcaPedida.js";
import { esAcuseSimple, hechoDeMenuSinElegir, menuDeCotizarAbierto } from "../domain/ofertaAceptada.js";
import { aceptaLaOferta, opcionesDelMenuAbierto } from "../domain/ofertaVigente.js";
import { leerOfertaVigente } from "../services/ofertaVigente.js";
import { ultimoTurnoDelBot } from "../domain/cotizarLaUnica.js";
import { respaldoCompleto } from "../domain/respaldoMarcas.js";
import { conocimientoParaElTurno } from "../domain/conocimientoProducto.js";
import { preguntaElLocal, preguntamosElLocal } from "../domain/storeSelection.js";
import { preguntaElDia, preguntamosElDia, respondeAlDiaDeLaVisita } from "../domain/customerCommitment.js";
import { ordenDeNoReusarLaVitrina, vitrinaQueNoEsSuMedida } from "../domain/vitrinaVieja.js";
import { extractTireSizes, formatTireSize, loQueFaltaDeLaMedida, medidaCanonica } from "../domain/tireSize.js";
import { getHistory, logAiRun, olvidarMedidaDeTrabajo, updateConversationFacts } from "../services/conversations.js";
import { hechoParaElChat } from "../domain/anuncio.js";
import { getAnunciosVigentes } from "../services/anunciosActivos.js";
import { getAiConfig, getPublishedStagePrompt, getStoreHours } from "../services/settings.js";
import { getPhaseFlags, toolEnabled } from "../services/phases.js";
import { buildSystemPrompt, hechoDeLaTarjeta } from "./prompts.js";
import { buildTools, type AgentContext } from "./tools.js";
import { getActiveDiscountOffer } from "../services/discountOffers.js";
import {
  discountOfferMessage,
  getPendingDiscountRule,
  pendingDiscountNoticeMessage,
} from "../services/discountOffers.js";
import { sql } from "../db/client.js";
import { activeBenefitFactsBlock, applicableBenefitTexts } from "../services/benefits.js";
import {
  consultaDeTemporadaDelTurno,
  ORDEN_DE_DERIVAR_SERVICIO_DE_TEMPORADA,
  ordenDeServicioDeTemporada,
} from "../services/hechosDeTemporada.js";
import { conElTelefonoDelTurno } from "../services/temporadaDelTurno.js";
import { anotarExposicion } from "../services/neumoPlan.js";
import { textoDeNeumo } from "../domain/neumoPlan.js";
import { aroDeLaMedida, medidaEstaPedida } from "../domain/medidaPedida.js";
import { arosDelCatalogo, pideAroComoProducto } from "../domain/aroProducto.js";
import { anotarMedidasEscritas, medidasDelPedido } from "../services/medidasDelPedido.js";
import { soltarMedidaAjena } from "../services/medidaAjena.js";
import { sinMedidasAjenas } from "../domain/medidaAjena.js";
import { fraseDeMedidasDelVehiculo } from "../domain/medidasDelVehiculo.js";
import { conLoQueElTextoFijoCalla, hechoDelPedidoVigente } from "../services/variasMedidas.js";
import { loQuePreguntaElCliente } from "../services/loQuePreguntaElCliente.js";
import {
  autorizaCotizacionEnEsteTurno, escalonContestado, esRespuestaDelMenuDePreferencia, ETIQUETA_DEL_ESCALON, cantidadDelTexto,
  extractVehicleYear, respuestaDePreferencia, type Escalones,
  esLaListaNumerada,
} from "../domain/salesIntent.js";
import { deLaMarcaEnSuMedida, findByCode, searchByText } from "../services/catalog.js";
import { preguntaDeEquivalente } from "../domain/equivalentePendiente.js";
import { chatReasoningEffort } from "./aiRequestPolicy.js";
import { elegirFaseOperativa } from "./faseOperativa.js";
import {
  consultaFueraDeCatalogoActiva,
  ORDEN_FUERA_DE_CATALOGO,
} from "../domain/alcanceComercial.js";
import { hechosDeRestricciones, restriccionesDeLlanta } from "../domain/restriccionesLlanta.js";
import { business } from "../config.js";
import { PREGUNTA_DE_LOCAL } from "../domain/storeSelection.js";
import { avisarSiHayEntrantesDespues, soloLoDelTurno } from "../pipeline/corteDelTurno.js";
import { esfuerzoDelVendedor, modeloCanary, rutaCanary } from "./canary.js";

const openai = nuevoClienteOpenAI();

/** Rondas del loop antes de rendirse; el rescate es la ronda siguiente. */
/**
 * Qué modelo atiende cada ronda del turno.
 *
 * Un turno sano se resuelve en 2–3 iteraciones (busca → pieza → responde). En
 * etapas post-cotización las dos primeras pueden usar `routineModel`; hoy se
 * configura igual a GPT-5.5 y solo se bajará después de un shadow eval. Si el
 * loop sigue, vuelve al principal y, al agotarse, el rescate siempre usa el
 * modelo de escalación con todo el contexto acumulado.
 *
 * Con OPENAI_ESCALATION_MODEL sin definir, config lo iguala al principal: sin
 * variable de entorno esto no cambia absolutamente nada.
 */
function modeloDelTurno(
  iteration: number,
  stage: AgentContext["conversation"]["stage"],
  exactoBarato = false,
  phone: string | null = null,
): string {
  const routineStage = stage === "cotizacion_enviada" || stage === "seguimiento_venta";
  if (routineStage && iteration < 2) return config.openai.routineModel;
  if (exactoBarato && iteration < 2) return config.openai.exactToolModel!;
  return iteration < Math.min(4, config.openai.maxToolIterations)
    ? modeloCanary("vendedor", phone, config.openai.model)
    : config.openai.escalationModel;
}

/**
 * CANARY DEL TURNO EXACTO (25-ago).
 *
 * El 45 % de las corridas de producción termina en `exact_tool_reply`: la
 * herramienta devuelve `mensaje_para_enviar` y ese texto sale VERBATIM — el
 * modelo no redactó nada, solo eligió la herramienta. Pagar el cerebro grande
 * por enrutar es el gasto más grande que queda (2,85 M de tokens vivos en 14
 * días, medido el 25-ago). Con OPENAI_EXACT_TOOL_MODEL, las dos primeras
 * rondas de las etapas NO rutinarias van con el barato, con una regla dura:
 * el barato SOLO puede enrutar. Si contesta texto libre (eso es prosa
 * comercial: territorio del principal) o llama una herramienta con efectos
 * reales, la ronda se repite con el principal y lo del barato se descarta
 * SIN ejecutarse. Las etapas rutinarias no cambian: ya tienen su propio
 * canary con OPENAI_ROUTINE_MODEL.
 *
 * Estas dos herramientas firman cosas (una cotización real, un WhatsApp al
 * asesor): un argumento mal elegido no se corrige con retry. El barato no
 * las toca ni para acertar.
 */
const HERRAMIENTAS_CON_EFECTOS = new Set(["generar_cotizacion", "notificar_vendedor", "agendar_visita"]);

/** Rollout estable por conversación: la misma conversación siempre cae del mismo lado. */
function turnoExactoBarato(conversationId: number, stage: AgentContext["conversation"]["stage"]): boolean {
  if (!config.openai.exactToolModel || config.openai.exactToolModel === config.openai.model) return false;
  const etapaRutinaria = stage === "cotizacion_enviada" || stage === "seguimiento_venta";
  if (etapaRutinaria) return false;
  return conversationId % 100 < config.openai.exactToolRollout;
}

/**
 * Red de seguridad del turno (16-ago).
 *
 * `ejecutarAgente` toca Postgres, OpenAI, el Interbot y WheelSize, y hasta hoy
 * ninguna de esas excepciones estaba capturada en el camino principal: subían
 * intactas hasta `pipeline/inbound.ts`, que solo hace `console.error`. El
 * cliente se quedaba sin ninguna respuesta, sin fila en `ai_runs` y sin aviso
 * al asesor — el fallo más caro posible, porque desde fuera parece que el bot
 * está muerto.
 *
 * Un turno SIEMPRE devuelve texto. Si no hay nada que decir, se dice lo mínimo
 * y queda registrado para que el guardián y el reporte diario lo vean.
 */
export async function runAgent(ctx: AgentContext, userText: string): Promise<string> {
  try {
    // El retomado desde humano (resumeBot) no pasa por el turno de index.ts.
    const texto = await conElTelefonoDelTurno(ctx.customerPhone, () => ejecutarAgente(ctx, userText));
    // El modelo contestó: si había un incidente de OpenAI abierto, se cierra y
    // soporte recibe el «volvió a responder» (services/avisosASoporte.ts).
    if (!ctx.turnoFallido) void reportarBotResponde("ia");
    return texto;
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    console.error("❌ El turno del agente se cayó entero:", mensaje);
    ctx.turnoFallido = true;
    void reportarFalloDelBot({ error, conversationId: ctx.conversation.id, puerta: "agente" });
    await logAiRun({
      conversationId: ctx.conversation.id,
      stage: ctx.conversation.stage,
      model: config.openai.model,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      iterations: 0,
      route: "failed",
      tools: [],
      error: `excepcion_no_capturada: ${mensaje}`,
    }).catch(() => {});
    return "Disculpa, se me cruzaron los cables un momento. ¿Me repites lo último, por favor?";
  }
}

async function ejecutarAgente(ctx: AgentContext, userText: string): Promise<string> {
  const startedAt = Date.now();
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens = 0;
  /** Solo Claude: lo que se escribió al caché se cobra aparte (ver services/billing.ts). */
  let cacheWriteTokens = 0;
  /** De lo anterior, lo escrito con TTL de 1 hora (se cobra 2×; ver chatClaude.ts, punto 5). */
  let cacheWrite1hTokens = 0;
  let reasoningTokens = 0;
  const usedTools: string[] = [];
  const executedCalls = new Set<string>();
  const resultadosPorFirma = new Map<string, string>();
  // EL HECHO «ESCRIBIÓ SU MEDIDA» SE ANOTA ANTES DE LEER LOS HECHOS (familia
  // 3, 19-oct): los entrantes de este turno quedan con `medida_escrita`, y de
  // ahí sale `medidaConfirmadaPorCliente`. Si la anotación falla, los lectores
  // leen el texto con el mismo lector: el turno no se cae por esto.
  const { anotadas, paraLaFicha } = await anotarMedidasEscritas(ctx.conversation.id, ctx.conversation.current_cycle)
    .catch((error) => {
      console.warn("⚠️ No se pudo anotar la medida escrita:", error);
      return { anotadas: [] as string[], paraLaFicha: null };
    });
  if (anotadas.length) {
    console.log(`📏 Conv ${ctx.conversation.id}: medida escrita por el cliente anotada como hecho: ${anotadas.join(", ")}`);
  }
  // La ficha, con la última que escribió DESPUÉS de lo último que le dijimos:
  // es lo que hace el turno normal al recibir el mensaje, y la retomada no pasa
  // por ahí. Una medida vieja recién anotada no pisa una ficha ya corregida.
  if (paraLaFicha) await updateConversationFacts(ctx.conversation.id, { tireSize: paraLaFicha });
  // La medida de una pregunta anterior no es la del carro (la retomada no pasa por index.ts).
  const ajenas = await soltarMedidaAjena(ctx.conversation.id, ctx.conversation.current_cycle)
    .catch((error) => { console.error("⚠️ No se pudo revisar la medida ajena:", error); return [] as string[]; });
  ctx.medidasAjenas = ajenas;
  const loQuePregunta = await loQuePreguntaElCliente(ctx.conversation.id, ctx.conversation.current_cycle, userText)
    .catch((error) => { console.error("⚠️ No se pudieron leer los hechos de su pregunta:", error); return null; });
  const pedidoDeVarias = await hechoDelPedidoVigente(ctx.conversation.id, ctx.conversation.current_cycle, userText)
    .catch((error) => { console.error("⚠️ No se pudo leer el pedido de varias medidas:", error); return null; });
  ctx.medidasDelVehiculo = loQuePregunta?.vehiculo?.medidas ?? [];
  ctx.fraseDeSuVehiculo = loQuePregunta?.vehiculo ? fraseDeMedidasDelVehiculo(loQuePregunta.vehiculo) : null;
  // El estilo se edita en /configuracion/ia; getAiConfig cachea 30 s en memoria.
  void avisarSiHayEntrantesDespues(ctx.conversation.id).catch(() => undefined);
  const [aiConfig, activeDiscount, pendingDiscount, salesFacts, phaseFlags, storeHours, benefitFacts, history] =
    await Promise.all([
      getAiConfig(),
      getActiveDiscountOffer(ctx.conversation.id),
      getPendingDiscountRule(ctx.conversation.id),
      getAgentSalesFacts(ctx.conversation.id),
      getPhaseFlags(),
      getStoreHours(),
      activeBenefitFactsBlock(),
      getHistory(ctx.conversation.id, config.openai.historyLimit, ctx.recibidoHasta ?? null),
    ]);
  // LA MEDIDA QUE EL CLIENTE NO DIO (Manuel, 1-sep, conv 13862): si la medida
  // en juego salió del vehículo o del aro, este turno puede mostrar opciones
  // pero no cotizar. Solo un `false` explícito enciende el candado: los mocks
  // viejos no traen el campo.
  // CON EL ARO DEL CLIENTE NO SE BLOQUEA (conv 3, 7-sep): «rin 14» → opciones
  // de ese aro con su medida a la vista; si elige una, se cotiza con esa
  // medida. El candado sigue para la medida deducida por el VEHÍCULO (1-sep).
  // LA QUE ACABA DE ESCRIBIR TAMBIÉN ES SUYA (familia 2-H, simulador 28-sep):
  // «Traverse, uso 215/65R16» llegó con la ficha todavía vacía y la pieza
  // cerró con «necesito la medida exacta… o una foto del costado».
  // El mensaje de este turno ya está guardado con su hecho `medida_escrita`
  // (familia 3, 19-oct): no se vuelve a leer aquí con otro lector.
  ctx.medidaSinConfirmar = salesFacts.medidaConfirmadaPorCliente === false && !salesFacts.aroDelCliente;
  // Sprint 3 (F-04): «las que más se usan en su vehículo» solo con vehículo en la ficha.
  ctx.vehiculoEnFicha = Boolean(salesFacts.vehicle);
  // EL HECHO SIGUE AL CANDADO (simulador Competimotor 18-nov, CM26): con la
  // ficha llena y sin vehículo registrado (fitment apagado: el modelo adivinó
  // la 185/60R14), el candado de generar_cotizacion estaba puesto pero el bot no
  // lo sabía; intentaba cotizar y parafraseaba el error al cliente.
  const hechoDeMedidaInferida = ctx.medidaSinConfirmar
    ? (politica.aperturaCorta && !ctx.vehiculoEnFicha
      // Sprint 3 (F-04): sin vehículo dicho, nada de «su vehículo».
      ? "MEDIDA NO CONFIRMADA POR EL CLIENTE: el cliente no ha escrito ninguna medida completa ni mandado foto del costado, y NO dijo su vehículo; toda medida en juego la dedujo el bot. PROHIBIDO decir que son «las que más se usan en su vehículo». "
      : "MEDIDA NO CONFIRMADA POR EL CLIENTE: el cliente no ha escrito ninguna medida completa ni mandado foto del costado; toda medida en juego la dedujo el bot por el vehículo o por el aro. Puedes mostrar opciones (son «las que más se usan en su vehículo»), pero ")
      + "PROHIBIDO llamar generar_cotizacion: el cierre pide la medida escrita del filo de la llanta (ej. 225/65R17) o una foto del costado. Con ella, buscar_llanta y ahí sí cotizas. Nunca le cuentes al cliente que algo «se bloqueó» ni lo que «pide el sistema»."
    : null;
  // MEDIA MEDIDA: SE PIDE LA MITAD QUE FALTA, NO LA MEDIDA ENTERA.
  //
  // El hecho de arriba sirve cuando el cliente no dijo NADA de su medida. Con
  // media —«MT 30.5 r15», «65 R 17», «185/64 R15»— pedirle «la medida» le hace
  // repetir lo que acaba de escribir, y el bot, sin nada que buscar, terminaba
  // adivinando: conv 18677 le ofreció una 215/75R15 como «la única que tengo
  // para lo que me pidió», y la 17668 cotizó 4 ZE310 215/40R17 por $511.96.
  const hechoDeMediaMedida = loQueFaltaDeLaMedida(userText);
  // ¿Le ofrecimos cotizar y contestó «gracias»? Eso es un sí (conv 11070,
  // 27-ago). Se calcula acá porque el último saliente ya está en `history`.
  // Ver `domain/ofertaAceptada.ts`.
  const ultimoDelBot = [...history].reverse().find((m) => m.role === "assistant");
  // El marcador de «la única» se busca en TODO el último turno del bot: el
  // «¿Se la cotizo?» sale en su propia fila, aparte de «Es la única que tengo…».
  const turnoDelBot = ultimoTurnoDelBot(history);
  const textoDelUltimoBot = typeof ultimoDelBot?.content === "string" ? ultimoDelBot.content : null;
  // La misma señal del pipeline para leer el día de la visita (agendar_visita).
  ctx.respondiendoAlDia = respondeAlDiaDeLaVisita({
    texto: userText,
    preguntamosElDia: preguntamosElDia(textoDelUltimoBot),
    preguntamosElLocal: preguntamosElLocal(textoDelUltimoBot),
  });
  // QUÉ SE OFRECIÓ SE LEE DEL HECHO guardado al enviar la oferta (regla del
  // 20-oct, `domain/ofertaVigente.ts`). La lectura del texto queda solo como
  // respaldo para hilos anteriores al deploy (y lo deja en el log).
  const ofertaLeida = await leerOfertaVigente(ctx.conversation.id, ctx.conversation.current_cycle);
  let aceptoOfertaPendiente: boolean;
  if (ofertaLeida.fuente === "hecho") {
    ctx.aceptoCotizacion = ofertaLeida.turnosAtras === 0 && aceptaLaOferta(ofertaLeida, userText);
    // La oferta de uno o dos turnos atrás (T115 conv 9684, 30-ago): con otra
    // respuesta en el medio, solo el sí fuerte la acepta.
    aceptoOfertaPendiente = !ctx.aceptoCotizacion && ofertaLeida.turnosAtras > 0 && aceptaLaOferta(ofertaLeida, userText);
    // ¿Quedó un menú de cotizar sin contestar? Con él abierto solo ELEGIR
    // autoriza `generar_cotizacion` (auditoría 19-oct, familia 2).
    ctx.menuSinElegir = opcionesDelMenuAbierto(ofertaLeida);
  } else {
    ctx.aceptoCotizacion = ofertaDeCotizacionAceptada(textoDelUltimoBot, userText, turnoDelBot);
    aceptoOfertaPendiente = !ctx.aceptoCotizacion && ofertaDeCotizacionVigenteAceptada(history, userText);
    ctx.menuSinElegir = menuDeCotizarAbierto(history);
  }
  if (aceptoOfertaPendiente) ctx.aceptoCotizacion = true;
  // La oferta amplia (también de opciones o comparación) sigue su lectura de
  // siempre; pero si hay un hecho de cotizar vigente, manda el hecho.
  const aceptoLaOferta = ofertaLeida.fuente === "hecho" && ofertaLeida.oferta
    ? Boolean(ctx.aceptoCotizacion) && !aceptoOfertaPendiente
    : ofertaDeCotizarAceptada(textoDelUltimoBot, userText, turnoDelBot);
  ctx.aceptoOfertaComercial = aceptoLaOferta;
  const textosDelCliente = [
    ...history.filter((m) => m.role === "user").map((m) => m.content),
    userText,
  ];
  // SERVICIOS Y ACEITE EN PROMOCIÓN (Black Friday de Depot, nov-2026): mientras
  // la promo corre, «cambio de aceite», «alineación para camioneta» o «ABC de
  // frenos» se contestan con la promo y se derivan al asesor, sin buscar
  // llantas (por eso cuentan como fuera de catálogo para las herramientas).
  // Quien compra llantas y pregunta por la alineación ya la tiene incluida:
  // esa consulta NO es de servicio. Fuera de fechas o sin promo, null.
  const consultaDeTemporada = consultaDeTemporadaDelTurno(textosDelCliente, {
    beneficios: await applicableBenefitTexts(),
  });
  const servicioDeTemporada = consultaDeTemporada?.tipo === "servicio" ? consultaDeTemporada : null;
  const ordenDeTemporada = consultaDeTemporada ? ordenDeServicioDeTemporada(consultaDeTemporada) : null;
  const fueraDeCatalogo = consultaFueraDeCatalogoActiva(textosDelCliente) || Boolean(servicioDeTemporada);
  ctx.consultaFueraDeCatalogo = fueraDeCatalogo;
  const restricciones = restriccionesDeLlanta(textosDelCliente);
  const hechoRestricciones = hechosDeRestricciones(restricciones);
  const faseOperativa = elegirFaseOperativa({
    etapaGuardada: ctx.conversation.stage,
    texto: userText,
    tieneCotizacion: Boolean(salesFacts.lastQuote),
    aceptoCotizar: aceptoLaOferta,
    ultimoMensajeBot: typeof ultimoDelBot?.content === "string" ? ultimoDelBot.content : null,
  });
  ctx.faseOperativa = faseOperativa;
  if (faseOperativa !== ctx.conversation.stage) {
    usedTools.push(`fase_operativa:${faseOperativa}`);
  }
  // La tarjeta del Kanban conserva el avance comercial. El prompt y las tools
  // siguen la necesidad del mensaje actual: una venta en seguimiento puede
  // volver a opciones sin borrar lo ya cotizado, y después retomar el cierre.
  const stagePrompt = await getPublishedStagePrompt(faseOperativa);
  const systemPrompt = buildSystemPrompt(aiConfig, {
    key: faseOperativa,
    name: stagePrompt.stage,
    objective: stagePrompt.objective,
    prompt: stagePrompt.prompt,
    version: stagePrompt.version,
  }, storeHours);
  const hechoTarjeta = hechoDeLaTarjeta(stagePrompt.stage, ctx.conversation.stage);
  // ¿La vitrina que ya salió es de otra medida que la que acaba de pedir?
  // (conv 11881, 27-ago: muestra por aro 15 re-etiquetada como 225/70R15, con
  // el precio de una 185/55R15 adentro). La medida sale del mensaje de ESTE
  // turno porque la etapa la mueve el clasificador recién al final.
  // Ver `domain/vitrinaVieja.ts`.
  const medidaDelTurno =
    extractTireSizes(userText).map(formatTireSize)[0] ?? salesFacts.tireSize ?? null;
  const [piezaPrevia] = await sql<{ metadata: {
    sizeLabel?: string | null;
    escalones?: Record<string, { nombre?: string; codigo?: string; precio_con_iva?: number; segunda_llanta?: SegundaLlanta | null } | null>;
    /** Medidas de las tarjetas que NO son la pedida: la pieza fue de equivalentes. */
    equivalentes?: string[];
    recomendado?: string;
  } | null }[]>`
    select metadata from messages
    where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
      and role='assistant' and metadata->>'piece' = 'options'
    order by created_at desc limit 1
  `;
  const vitrinaAjena = piezaPrevia
    ? vitrinaQueNoEsSuMedida(
        {
          sizeLabel: piezaPrevia.metadata?.sizeLabel ?? null,
          etiquetas: Object.values(piezaPrevia.metadata?.escalones ?? {})
            .map((e) => e?.nombre ?? "")
            .filter(Boolean),
        },
        medidaDelTurno,
      )
    : null;
  if (history.at(-1)?.role === "user" && history.at(-1)?.content === userText) history.pop();
  ctx.currentUserText = userText;
  ctx.storeHours = storeHours;
  const allTools = buildTools(ctx);
  // La lista publicada por el administrador vuelve a ser la autoridad completa
  // para esta necesidad del turno. Un segundo recorte fijo por fase revivió el
  // dead-state del ticket 2150 (conv 8318, 29-ago): seguimiento no podía buscar
  // una medida que el cliente acababa de pedir.
  const HERRAMIENTAS_FUERA_DE_CATALOGO = new Set([
    "notificar_vendedor", "ubicacion_locales", "local_mas_cercano", "agendar_visita",
  ]);
  const allowed = new Set(
    fueraDeCatalogo
      ? stagePrompt.allowedTools.filter((name) => HERRAMIENTAS_FUERA_DE_CATALOGO.has(name))
      : stagePrompt.allowedTools,
  );
  // Gate de fases: aunque el prompt permita una tool, si está gateada solo se
  // ofrece con su fase encendida. Las no gateadas pasan siempre.
  const localTools =
    allowed.size === 0
      ? []
      : allTools.filter(
          (tool) => allowed.has(tool.function.name) && toolEnabled(tool.function.name, phaseFlags),
        );
  const tools: ChatCompletionTool[] = localTools.map(({ execute: _execute, ...tool }) => ({
    type: "function",
    function: tool.function,
  }));
  // ORDEN DE LOS MENSAJES = PRECIO DE LA ENTRADA (16-ago).
  //
  // OpenAI cachea el PREFIJO del prompt y lo cobra a un décimo ($0,50/M contra
  // $5/M). El prefijo solo vale mientras sea idéntico byte a byte, así que se
  // corta en el primer bloque que cambie entre turnos.
  //
  // Hasta hoy el índice 1 era salesFactsPrompt, que lleva dentro
  // `hace N min` — un número distinto en cada turno. Resultado medido el
  // 10-ago en producción: 10.086 tokens cacheados por llamada contra un
  // prompt de sistema de 10.471. Es decir, el caché cubría el system y se
  // cortaba justo ahí; el historial y los esquemas de tools se pagaban
  // enteros en cada llamada. Esos 4.534 tokens vivos eran el 74,8% de la
  // factura.
  //
  // Ahora lo volátil va DESPUÉS del historial: el prefijo pasa a ser
  // [system][historial], que dentro de una conversación solo crece por el
  // final y por tanto se reutiliza. Los bloques de hechos y descuentos no
  // pierden fuerza por ir al final — al contrario, quedan más cerca del
  // mensaje del cliente, que es donde más se respetan.
  const marcaDelTurno = marcaPreguntada(userText);
  // Marca preguntada SIN medida en juego: la consulta al catálogo se hace
  // aquí, determinística, y el resultado le llega al modelo como hecho
  // (T115 P10, 31-ago: el mini mandó la guía de medida sin nombrar a Kenda).
  // El anuncio por el que llegó: sin él, «la del anuncio» no significa nada.
  const anuncioDelChat = await anuncioDeLaConversacion(ctx.conversation.id).catch(() => null);
  let hechoDeMarca: string | null = null;
  if (marcaDelTurno && !salesFacts.tireSize && extractTireSizes(userText).length === 0) {
    const deLaMarca = searchByText(marcaDelTurno, 40).filter((p) =>
      esDeLaMarcaPedida(p.brand, marcaDelTurno));
    usedTools.push("buscar_catalogo");
    const aros = [...new Set(deLaMarca.map((p) => p.sizeLabel).filter(Boolean))].slice(0, 5);
    hechoDeMarca = deLaMarca.length
      ? `CATÁLOGO CONSULTADO (fuente determinística): SÍ hay ${marcaDelTurno} disponible — ${deLaMarca.length} llantas (ej. ${aros.join(", ")}). Dile que sí la manejan y pide la medida, foto o vehículo para afinar.`
      : `CATÁLOGO CONSULTADO (fuente determinística): NO hay ${marcaDelTurno} en el catálogo ahora. Dilo con claridad y ofrece las marcas que sí maneja (${business.brands.join(", ")}).`;
  }
  // …Y CON LA MEDIDA YA SABIDA (22-dic-2026): «De pronto dispone en marca
  // triangle ?» (3449) y «En marca kapsen tiene» (Mundillantas 2356) recibieron la
  // misma lámina sin buscar nada, con esa marca en la lista de pedido. La
  // búsqueda se hace aquí y el modelo recibe los códigos.
  let marcaEnSuMedida = false;
  const medidaConMarca = medidaCanonica(userText) ?? salesFacts.tireSize;
  if (politica.listaDePedido && marcaDelTurno && medidaConMarca) {
    const enSuMedida = deLaMarcaEnSuMedida(marcaDelTurno, medidaConMarca, userText).slice(0, 3);
    if (enSuMedida.length) {
      marcaEnSuMedida = true;
      usedTools.push("buscar_llanta");
      hechoDeMarca = `CATÁLOGO CONSULTADO (fuente determinística): SÍ hay ${marcaDelTurno} en ${medidaConMarca}: `
        + `${enSuMedida.map((p) => `${p.brand} ${p.design} (código ${p.code})`).join(", ")}. `
        + "Muéstrasela AHORA con preparar_opciones y esos códigos; no repitas las opciones anteriores ni digas que un asesor la revisa.";
    }
  }
  // EL DESCANSO DEL ACUSE (T115 conv 9887 turno 10, 30-ago): el turno pasado
  // el bot ya preguntó local o día y el cliente respondió un puro acuse. El
  // borrador NO debe volver a empujar — el guardián lo corregía, pero un
  // borrador que necesita rescate ya es la falla. Determinístico.
  const textoUltimoDelBot = typeof ultimoDelBot?.content === "string" ? ultimoDelBot.content : "";
  // Y su prima (T115 conv 12682 turno 6, corrida 4): visita YA registrada con
  // local elegido y el cliente solo acusa — el borrador tampoco debe reabrir
  // gestión comercial; el guardián lo rescataba, pero el borrador es la falla.
  const visitaCerrada = Boolean(salesFacts.visitDate && salesFacts.nearestStore);
  // Y el acuse que viene tras una objeción o comparación («me sale más con
  // cuenta» → «Gracias») tampoco quiere otro empuje: T115 H05 turno 10,
  // 31-ago — el borrador del mini reofreció opciones y preguntó «¿cuál
  // prefiere?» a quien se estaba yendo a comparar.
  const usuariosPrevios = history.filter((m) => m.role === "user" && typeof m.content === "string");
  const penultimoDelCliente = String(usuariosPrevios.at(-2)?.content ?? usuariosPrevios.at(-1)?.content ?? "");
  const objecionPrevia = /me\s+sale\s+m[aá]s|m[aá]s\s+con\s+cuenta|[bv]oy\s+a\s+(?:mirar|ver|comparar|pensar)|est[aá]\s+car[oa]|muy\s+car[oa]s?|no\s+me\s+alcanza|lo\s+(?:voy\s+a\s+)?pienso/i
    .test(penultimoDelCliente.normalize("NFD").replace(/[̀-ͯ]/g, ""));
  // LA OBJECIÓN MANDA SOBRE LA OFERTA: tras «me sale más con cuenta», la
  // re-oferta suave del bot + un «Gracias» disparaba «aceptó la oferta» y la
  // orden de cotizar — el cliente que se despedía recibía otro empuje con
  // precio (T115 H05 t10, corrida 5 del 31-ago). Si hubo objeción y el
  // cliente solo acusa, el descanso gana aunque el último mensaje ofreciera.
  const acuseTrasObjecion = objecionPrevia && esAcuseSimple(userText);
  const descansoDelAcuse =
    (acuseTrasObjecion || (!aceptoLaOferta && !ctx.aceptoCotizacion
      && esAcuseSimple(userText)
      && (preguntaElLocal(textoUltimoDelBot) || preguntaElDia(textoUltimoDelBot) || visitaCerrada
        // Y EL «OK» A UNA RESPUESTA QUE NO PREGUNTABA NADA (conv 19879 y captura
        // de Joaquín, 16-sep): el bot explicó el descuento en efectivo, el
        // cliente dijo «Ok» dos veces y recibió la misma explicación dos veces
        // más. Sin pregunta ni oferta pendiente, un acuse no pide que le
        // repitan el último tema.
        || (Boolean(textoUltimoDelBot.trim()) && !/\?/.test(textoUltimoDelBot)))));
  if (acuseTrasObjecion) ctx.aceptoCotizacion = false;
  // LA ZANAHORIA DEL ASESOR SE EJECUTA O SE SUELTA (T115 conv 8288, corrida 4):
  // si algún turno ya ofreció asesor y el aviso nunca salió, el modelo recibe
  // la obligación por delante. La negativa del cliente la apaga.
  // Cuenta también la alerta de escalamiento del ciclo (CM04/CM05, simulador
  // Competimotor 18-nov): ver `avisoRegistradoEnElCiclo`.
  const hayAvisoEnCiclo = await avisoRegistradoEnElCiclo(ctx.conversation.id, ctx.conversation.current_cycle);
  const ofrecioAsesorSinAvisar = !hayAvisoEnCiclo
    && history.some((m) => m.role === "assistant" && typeof m.content === "string" && ofrecioAsesor(m.content));
  // Tema fuera del catálogo sin aviso todavía: derivar es la respuesta, no un
  // adorno (T115 E02, 31-ago: el mini explicó el servicio sin derivarlo nunca).
  const fueraDeCatalogoSinAviso = Boolean(ctx.consultaFueraDeCatalogo) && !hayAvisoEnCiclo;
  // LA CONSULTA TÉCNICA SE EJECUTA, NO SE SUGIERE (T115 conv 11274 turno 8,
  // 30-ago): pedírselo al modelo no alcanzó — llamó dos veces al catálogo y
  // dijo «no tengo el dato». respaldo_marcas es determinística y barata: se
  // corre aquí y el resultado le llega como hecho, registrado en la huella.
  const esPreguntaTecnica = preguntaTecnicaDeRespaldo(userText);
  if (esPreguntaTecnica) usedTools.push("respaldo_marcas");
  // EL CONOCIMIENTO DE PRODUCTO TAMBIÉN VIAJA COMO HECHO (17-nov-2026): lonas,
  // km, lluvia, uso, DOT, diferencias y competencia — las preguntas que el bot
  // contestaba «no tengo ese dato» o contestaba mal. Ver domain/conocimientoProducto.ts.
  // Los modelos «sobre la mesa» salen de los últimos mensajes de la visita.
  const hechoDeConocimiento = conocimientoParaElTurno(
    userText,
    history.slice(-8).map((m) => (typeof m.content === "string" ? m.content : "")),
  );
  // Las tres obligaciones del modelo débil (nivel 2 del T115, 31-ago):
  // pedir humano notifica, pedir cotización cotiza, cambiar cantidad recotiza.
  const pidioHumano = pidioHumanoExplicito(userText);
  // «las. winrun» tras la vitrina: eligió una opción por su nombre — se cotiza
  // en este turno, sin preguntarle si quiere (producción, 31-ago 23:59; misma
  // familia que «la económica» de Q04).
  // …Y POR MODELO O CON VERBO («deme la r380», «cotizeme la winrun», «deme
  // la premium» sobre la lámina): conv 3, 7-sep. Se resuelve contra los
  // códigos de la última lámina; con dos del mismo nombre (R380 en 185/60 y
  // 185/70) se pregunta cuál, no se reenvía la lámina.
  const vitrina: OpcionDeVitrina[] = (salesFacts.codigosDeLaVitrina ?? [])
    .map((codigo) => findByCode(codigo))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null }));
  const eleccion = !pidioHumano && vitrina.length ? eleccionDeLaVitrina(userText, vitrina) : null;
  // NOMBRAR UNA MARCA SOLO ES ELEGIR SI ESA MARCA ESTÁ EN LA LÁMINA, y si el
  // mensaje no trae una medida nueva. Conv 19457 (14-sep): con la lámina de
  // 225/65R17 en pantalla el cliente escribió «Y en 215 70 r16» + «En Kenda» —
  // una búsqueda nueva— y se leyó como «elijo la Kenda»: salió una cotización
  // de 4 KENDA KR50 H/T que nadie pidió, a quien buscaba llanta para lodo.
  const marcaNombrada = !pidioHumano && salesFacts.escalones !== null && !eleccion
    ? marcaElegidaASecas(userText)
    : null;
  const marcaElegida = marcaNombrada
    && extractTireSizes(userText).length === 0
    && vitrina.some((o) => esDeLaMarcaPedida(o.marca, marcaNombrada))
    ? marcaNombrada
    : null;
  const pidioCotizar = !pidioHumano && (pidioCotizacionExplicita(userText) || marcaElegida !== null || eleccion?.tipo === "una");
  // Elegir una de las opciones mostradas ES la autorización: abre el candado
  // de generar_cotizacion igual que un «sí» a la oferta.
  if (marcaElegida || eleccion?.tipo === "una") ctx.aceptoCotizacion = true;
  const pidioUnTelefono = pideTelefono(userText);
  // LA EQUIVALENTE EN PANTALLA (conv 13635, 1-sep). Dos turnos de esa
  // conversación que el modelo no supo llevar solo:
  //
  //  (a) «Bueno, bonito y barato» con opciones equivalentes en pantalla: el
  //      modelo buscó de nuevo, no entregó ninguna y preguntó «¿quiere que le
  //      envíe esa opción para revisar?». Lo que corresponde: entregar la del
  //      escalón y cerrar con la pregunta de consentimiento, sola.
  //  (b) «Ok» a esa pregunta: el modelo volvió a buscar y a mandar opciones en
  //      vez de cotizar. Lo que corresponde: generar_cotizacion con ESA llanta.
  //
  // Los dos son hechos determinísticos y viajan como orden, no como sugerencia.
  const equivalentesEnPantalla = (piezaPrevia?.metadata?.equivalentes?.length ?? 0) > 0;
  const preferenciaDelTurno = respuestaDePreferencia(userText);
  const escalonEnPantalla = (nivel: "economica" | "equilibrada" | "premium") => {
    const opcion = piezaPrevia?.metadata?.escalones?.[nivel];
    const producto = opcion?.codigo ? findByCode(opcion.codigo) : undefined;
    return opcion?.codigo && opcion.nombre
      ? {
          codigo: opcion.codigo, nombre: opcion.nombre, precio: opcion.precio_con_iva ?? null, medida: producto?.sizeLabel ?? null,
          // Cómo se dice el precio de esa opción (la cuenta con Black Friday, el «c/u» sin ella).
          precioDicho: opcion.precio_con_iva
            ? precioDeLaOpcionGuardada(politica.promocionDeTemporada, { precio_con_iva: opcion.precio_con_iva, segunda_llanta: opcion.segunda_llanta })
            : null,
        }
      : null;
  };
  let ordenDeEquivalente: string | null = null;
  if (equivalentesEnPantalla && !salesFacts.lastQuote && !ctx.consultaFueraDeCatalogo && !pidioHumano) {
    if (ctx.aceptoCotizacion || aceptoLaOferta) {
      // La llanta que el bot mismo nombró en su pregunta, si la nombró.
      // Con hecho guardado, la llanta ofrecida es la del hecho; el texto, solo respaldo.
      const codigoOfrecido = ofertaLeida.fuente === "hecho" ? ofertaLeida.oferta?.codigo ?? null : null;
      const nombrada = ofertaLeida.fuente === "hecho"
        ? null
        : textoUltimoDelBot.match(/¿\s*(?:le|se\s+las?)\s+cotizo\s+las?\s+\*([^*]+)\*/i)?.[1]?.trim().toUpperCase() ?? null;
      const candidatas = (["economica", "equilibrada", "premium"] as const).map(escalonEnPantalla).filter(Boolean);
      const elegida = candidatas.find((c) => codigoOfrecido && c!.codigo === codigoOfrecido)
        ?? candidatas.find((c) => nombrada && c!.nombre.toUpperCase() === nombrada)
        ?? candidatas.find((c) => c!.codigo === piezaPrevia?.metadata?.recomendado)
        ?? null;
      if (elegida) {
        ordenDeEquivalente =
          `EL CLIENTE ACEPTÓ LA EQUIVALENTE (fuente determinística): le ofreciste la *${elegida.nombre}*${elegida.medida ? ` en ${elegida.medida}` : ""} —otra medida que la pedida— y contestó «${userText.trim().slice(0, 60)}», que es un sí. `
          + `Llama generar_cotizacion AHORA MISMO con code ${elegida.codigo} y 4 llantas (o la cantidad que él haya dicho). `
          + "PROHIBIDO buscar_llanta, PROHIBIDO preparar_opciones, PROHIBIDO volver a preguntar nada: la pieza ya la tiene y ya dijo que sí.";
      }
    } else if (preferenciaDelTurno) {
      const nivel = preferenciaDelTurno === "precio" ? "economica" : preferenciaDelTurno;
      const delEscalon = escalonEnPantalla(nivel);
      if (delEscalon) {
        const pregunta = preguntaDeEquivalente({ recomendacion: delEscalon.nombre, medida: delEscalon.medida });
        ordenDeEquivalente =
          `EL CLIENTE CONTESTÓ SU PREFERENCIA (fuente determinística) y las opciones en pantalla son EQUIVALENTES (otra medida que la pedida). `
          + `Entrega LA del escalón que eligió: *${delEscalon.nombre}*${delEscalon.precioDicho ? ` — ${delEscalon.precioDicho}` : ""}${delEscalon.medida ? ` en ${delEscalon.medida}` : ""}, en UNA frase, y cierra en un mensaje aparte (---) EXACTAMENTE con: «${pregunta}». `
          + "PROHIBIDO llamar generar_cotizacion (todavía no dio su sí a la otra medida), PROHIBIDO buscar_llanta o preparar_opciones (ya las tiene en pantalla), PROHIBIDO preguntar «¿quiere que le envíe esa opción?» o cerrar con «si acepta esa equivalente»: la única pregunta del turno es la de cotizar.";
      }
    }
  }
  if (ordenDeEquivalente) usedTools.push("orden_equivalente");
  const cantidadNueva = cantidadDelTexto(userText, textoUltimoDelBot);
  const cantidadCambia = cantidadNueva !== null
    && salesFacts.lastQuote !== null
    && !ctx.consultaFueraDeCatalogo;
  // Una sola vuelta forzada por turno: si el modelo intenta cerrar el turno
  // con la obligación sin cumplir, se le recuerda UNA vez y se le devuelve el
  // control (T115 nivel 2, 31-ago: el mini recomendaba y aún así preguntaba
  // «¿le cotizo?» a quien ya la había pedido con todas sus letras).
  // EL ARO PEDIDO CONTRA LA MEDIDA QUE VENÍA ACTIVA. Tres casos, no dos:
  //
  // 1. Sin medida activa: el aro manda la vitrina, como siempre.
  // 2. Aro que COINCIDE con la medida activa: es una aclaración de la MISMA
  //    llanta, no un pedido nuevo (producción, 31-ago 17:32: el cliente dio
  //    33X12.5R20, agregó «en rin 20» y la regla recién estrenada le mandó
  //    equivalentes de calle absurdas para una llanta de lodo). No dispara.
  // 3. Aro que NO coincide (rin 15 con una 33X12.5R20 en la ficha): el cliente
  //    CAMBIÓ de llanta. Hasta hoy no había este caso: la medida vieja no se
  //    borraba nunca dentro del ciclo —solo al reiniciar el chat o al caducar—
  //    y seguía entrando al prompt como «medida confirmada» y al filtro de
  //    medidas permitidas, hasta que una 33X12.5R20 salió rotulada «MEDIDA
  //    EXACTA» a quien había pedido aro 15 (producción, 31-ago 14:02).
  //    Se olvida la medida vieja AQUÍ, antes de armar el prompt, para que este
  //    mismo turno ya no la vea.
  // ARO COMO PRODUCTO, NO COMO MEDIDA (R-24): «¿tienen aros de 15?» con aros
  // en el catálogo no es un aro de llanta — ni olvida la medida activa ni
  // fuerza la vitrina: el turno es de `buscar_aros`. Depot (sin aros) idéntico.
  const pideAros = pideAroComoProducto(userText) && arosDelCatalogo().length > 0;
  const aroCrudo = pideAros ? null : (aroPedido(userText) ?? aroRespondido(userText, textoUltimoDelBot));
  const aroDeLaFicha = aroDeLaMedida(salesFacts.tireSize);
  const cambioDeAro = aroCrudo !== null && aroDeLaFicha !== null && aroCrudo !== aroDeLaFicha;
  if (cambioDeAro) {
    await olvidarMedidaDeTrabajo(ctx.conversation.id);
    salesFacts.tireSize = null;
    salesFacts.selectedProductCode = null;
  }
  const aroDelTurno = salesFacts.tireSize ? null : aroCrudo;
  // EL ESCALÓN CONTESTADO CON REPLY. Solo cuando WhatsApp confirma que el
  // cliente citó el menú: ahí «2» es el escalón y no dos llantas, sin que el
  // modelo tenga que deducirlo de los últimos salientes.
  // Si el menú era la LISTA con precios, «2» es la posición 2 de esa lista y no
  // un escalón: `opcionPorPosicion` es el dueño único (con dos opciones la 2 es
  // la premium; el escalón del medio no existe).
  const posicionElegidaDeLaLista = posicionElegida(userText);
  // La lámina como el cliente la vio: la lista guardada manda sobre los escalones (chat 3246).
  const piezaVista = { escalones: salesFacts.escalones, lista: salesFacts.listaMostrada ?? undefined };
  const citoLaLista = esLaListaNumerada(ctx.mensajeCitado);
  const escalonPorReply =
    esRespuestaDelMenuDePreferencia(userText, null, ctx.mensajeCitado ?? null)
      ? (citoLaLista && posicionElegidaDeLaLista !== null
          ? opcionPorPosicion(piezaVista, posicionElegidaDeLaLista)?.escalon
          : null) ?? respuestaDePreferencia(userText)
      : null;
  // EL ESCALÓN CONTESTADO SIN REPLY, cuando lo último que dijimos fue el menú
  // (simulador, 1-sep, caso 13862 turno 4: «La 2» tras el menú → el modelo dio
  // el precio y no cotizó). Misma heurística que ya usa `generar_cotizacion`
  // para leer ese «2» como escalón y no como cantidad. Con la medida sin
  // confirmar NO aplica: ahí lo que toca es pedir la medida.
  // …Y CON PALABRAS TAMBIÉN (auditoría 2-6 sep, familia C). «Premium»,
  // «Costo», «Equilibrio» no tienen otra lectura que el escalón; hasta hoy solo
  // el número abría este camino y la palabra iba al modelo como sugerencia:
  // en 3 de 14 respuestas al menú el modelo no cotizó (convs 15193, 14577,
  // 15031) y el candado siguiente ofreció OTRO escalón. Ver `escalonContestado`.
  // Con UNA sola llanta en la lámina no hubo menú: «Precio» no es el escalón
  // «Costo» (auditoría 19-oct, chat 27992).
  const opcionesEnLaLamina = new Set(Object.values(salesFacts.escalones ?? {})
    .map((o) => o?.codigo).filter(Boolean)).size;
  const escalonSinReply =
    !escalonPorReply && !ctx.medidaSinConfirmar && salesFacts.escalones
      ? escalonContestado(userText, textoUltimoDelBot, null, { huboMenu: opcionesEnLaLamina >= 2 })
      : null;
  const opcionPorLista = escalonSinReply && posicionElegidaDeLaLista !== null
    && esLaListaNumerada(textoUltimoDelBot)
    ? opcionPorPosicion(piezaVista, posicionElegidaDeLaLista)
    : null;
  if (escalonSinReply) ctx.aceptoCotizacion = true;
  const opcionDelEscalon = opcionPorLista
    ?? (escalonSinReply
      ? salesFacts.escalones?.[escalonSinReply === "precio" ? "economica" : escalonSinReply] ?? null
      : null);
  // EL CLIENTE CONTESTÓ EL MENÚ SIN ELEGIR: un acuse, una cantidad, un
  // «quiero» o un «cotícela» que sin menú habrían autorizado, pero que no dicen
  // cuál. El hecho dice lo mismo que el candado de `generar_cotizacion`.
  const menuContestadoSinElegir = (ctx.menuSinElegir ?? 0) >= 2
    && !ctx.aceptoCotizacion
    && !autorizaCotizacionEnEsteTurno(userText, false, { menuSinElegir: true })
    && (esAcuseSimple(userText) || autorizaCotizacionEnEsteTurno(userText, false));
  if (menuContestadoSinElegir) usedTools.push("menu_sin_elegir");
  let vueltaForzadaUsada = false;
  let recordatorioDeObligacion: string | null = null;
  const bloquesVolatiles: ChatCompletionMessageParam[] = [
    { role: "system", content: salesFactsPrompt(salesFacts, ctx.resumedFromHuman) },
    ...(hechoTarjeta ? [{ role: "system" as const, content: hechoTarjeta }] : []),
    ...(aceptoLaOferta && !acuseTrasObjecion
      ? [{ role: "system" as const, content: ordenDeCotizarYa(userText) }] : []),
    ...(ordenDeEquivalente && !acuseTrasObjecion
      ? [{ role: "system" as const, content: ordenDeEquivalente }] : []),
    ...(menuContestadoSinElegir
      ? [{ role: "system" as const, content: hechoDeMenuSinElegir(userText, ctx.menuSinElegir ?? 3) }] : []),
    ...(!aceptoLaOferta && aceptoOfertaPendiente
      ? [{ role: "system" as const, content: recordatorioDeOfertaPendiente(userText) }]
      : []),
    // Marca preguntada y dato técnico: los dos hechos de T115 conv 11274
    // (30-ago). Ver domain/consultaConRespaldo.ts.
    ...(marcaDelTurno && !marcaEnSuMedida ? [{ role: "system" as const, content: ordenDeNombrarLaMarca(marcaDelTurno) }] : []),
    ...(hechoDeMarca ? [{ role: "system" as const, content: hechoDeMarca }] : []),
    // Un anuncio que solo trae el id (sin título ni texto) no le dice nada al
    // vendedor: no se le manda el hecho, igual que antes de guardar el id. Los
    // anuncios que el negocio cargó en Ajustes viajan aunque el chat no traiga
    // referral: «la llanta del anuncio» sin ellos no significa nada.
    ...await (async () => {
      const hecho = hechoParaElChat(anuncioDelChat, await getAnunciosVigentes().catch(() => []));
      return hecho ? [{ role: "system" as const, content: hecho }] : [];
    })(),
    ...(hechoDeMedidaInferida ? [{ role: "system" as const, content: hechoDeMedidaInferida }] : []),
    ...(loQuePregunta?.hechos ?? []).map((content) => ({ role: "system" as const, content })),
    ...(pedidoDeVarias ? [{ role: "system" as const, content: pedidoDeVarias }] : []),
    ...(hechoDeMediaMedida ? [{ role: "system" as const, content: `MEDIA MEDIDA SOBRE LA MESA. ${hechoDeMediaMedida}` }] : []),
    ...(aroDelTurno ? [{ role: "system" as const, content: ordenDeMostrarPorAro(aroDelTurno) }] : []),
    ...(escalonPorReply
      ? [{
          role: "system" as const,
          content: ordenDeResponderElEscalon(ETIQUETA_DEL_ESCALON[escalonPorReply]),
        }]
      : []),
    ...(escalonSinReply
      ? [{
          role: "system" as const,
          content: `RESPUESTA AL MENÚ DE PREFERENCIA (fuente determinística): el cliente eligió el escalón «${ETIQUETA_DEL_ESCALON[opcionPorLista?.escalon ?? escalonSinReply]}»${opcionDelEscalon ? `, que en la última pieza de opciones es *${opcionDelEscalon.nombre}* (${precioDeLaOpcionGuardada(politica.promocionDeTemporada, opcionDelEscalon)}, código ${opcionDelEscalon.codigo})` : ""}. Llama generar_cotizacion AHORA MISMO${opcionDelEscalon ? ` con code ${opcionDelEscalon.codigo}` : " con ESA opción"} y 4 llantas (o la cantidad que haya dicho). PROHIBIDO leer ese número como cantidad, PROHIBIDO volver a preguntar qué prefiere, PROHIBIDO preguntar si la quiere o anunciar que «se la prepara»: la cotización sale en este turno o no sale.`,
        }]
      : []),
    ...(esPreguntaTecnica
      ? [{
          role: "system" as const,
          content:
            `${ordenDeConsultarRespaldo()}\n\nRESULTADO DE respaldo_marcas (ya consultado por el sistema): `
            + JSON.stringify(respaldoCompleto()),
        }]
      : []),
    ...(hechoDeConocimiento ? [{ role: "system" as const, content: hechoDeConocimiento }] : []),
    ...(ofrecioAsesorSinAvisar
      ? [{ role: "system" as const, content: ordenDeNotificarLoPrometido() }]
      : []),
    ...(pidioHumano ? [{ role: "system" as const, content: ordenDeNotificarHumano() }] : []),
    ...(fueraDeCatalogoSinAviso && !pidioHumano && servicioDeTemporada
      ? [{ role: "system" as const, content: ORDEN_DE_DERIVAR_SERVICIO_DE_TEMPORADA }]
      : []),
    ...(fueraDeCatalogoSinAviso && !pidioHumano && !servicioDeTemporada
      ? [{
          role: "system" as const,
          content:
            "TEMA FUERA DEL CATÁLOGO SIN DERIVAR (fuente determinística): la consulta activa es un "
            + "servicio que este canal no confirma. Llama notificar_vendedor UNA VEZ en este turno con "
            + "el resumen del pedido, dile al cliente que el asesor le confirma, y no lo interrogues. "
            + "PROHIBIDO afirmar o negar el servicio por tu cuenta.",
        }]
      : []),
    ...(pidioCotizar && !marcaElegida ? [{ role: "system" as const, content: ordenDeCotizarLoPedido() }] : []),
    ...(eleccion?.tipo === "una"
      ? [{
          role: "system" as const,
          content:
            `EL CLIENTE ELIGIÓ *${eleccion.opcion.marca} ${eleccion.opcion.diseno}*${eleccion.opcion.medida ? ` en ${eleccion.opcion.medida}` : ""} `
            + `de la lámina que tiene en pantalla (fuente determinística, código ${eleccion.opcion.codigo}). Elegir ES pedir la cotización: `
            + `llama generar_cotizacion AHORA MISMO con code ${eleccion.opcion.codigo} y 4 llantas (o la cantidad que haya dicho). `
            + `Si solo dio el aro, la medida es la de ESA opción y así se cotiza. PROHIBIDO pedirle la medida, PROHIBIDO reenviar opciones, `
            + `PROHIBIDO preguntarle si la quiere: ya eligió.`,
        }]
      : []),
    ...(eleccion?.tipo === "varias"
      ? [{
          role: "system" as const,
          content:
            `EL CLIENTE SEÑALÓ ${eleccion.opciones[0].marca} ${eleccion.opciones[0].diseno}, pero en la lámina hay ${eleccion.opciones.length} con ese nombre: `
            + eleccion.opciones.map((o) => `*${o.medida ?? "?"}* (código ${o.codigo})`).join(", ")
            + `. Pregúntale en UNA línea cuál de esas medidas es la suya y nada más. PROHIBIDO reenviar la lámina y PROHIBIDO pedirle «la medida exacta» en abstracto: ofrécele las dos que hay.`,
        }]
      : []),
    ...(pidioUnTelefono
      ? [{
          role: "system" as const,
          content:
            "PIDE UN TELÉFONO (fuente determinística): el contacto directo del local es ESTE mismo WhatsApp. Contesta en una frase que por aquí le atienden directo. "
            + "PROHIBIDO decir que no tienes teléfono o número, PROHIBIDO dar uno, y PROHIBIDO reenviar opciones por esta pregunta.",
        }]
      : []),
    ...(marcaElegida
      ? [{
          role: "system" as const,
          content:
            `EL CLIENTE ELIGIÓ ${marcaElegida} de las opciones mostradas (fuente determinística). `
            + `Cotízala AHORA con generar_cotizacion — 4 llantas si no dijo otra cantidad, el producto `
            + `de ${marcaElegida} que le mostraste. PROHIBIDO preguntarle si la quiere: ya eligió.`,
        }]
      : []),
    ...(cantidadCambia ? [{ role: "system" as const, content: ordenDeRecotizarCantidad(cantidadNueva) }] : []),
    ...(descansoDelAcuse
      ? [{
          role: "system" as const,
          content:
            "ACUSE SIN NADA PENDIENTE (fuente determinística): el cliente respondió solo un acuse "
            + "cuando tú ya pediste el local o el día, su visita ya está registrada con local elegido, "
            + "o tu mensaje anterior fue una explicación sin pregunta. PROHIBIDO repetir lo que ya "
            + "dijiste en tu mensaje anterior (precio, descuento, forma de pago, beneficios), "
            + "PROHIBIDO repetir preguntas ya hechas y PROHIBIDO abrir gestión comercial nueva (visita, "
            + "ubicación, cierre, cotización, beneficios) en este turno: agradece o confirma en una "
            + "línea, quédate disponible y nada más.",
        }]
      : []),
    ...(vitrinaAjena && medidaDelTurno
      ? [{ role: "system" as const, content: ordenDeNoReusarLaVitrina(vitrinaAjena, medidaDelTurno) }]
      : []),
    // Los beneficios vigentes de la tabla, como hecho (P-03, reunión 25-ago):
    // sin esto el bot decía «el balanceo es aparte» mientras su propia
    // cotización imprimía «alineación y balanceo incluidos». Va en los bloques
    // volátiles —detrás del historial— para no romper el prefijo del caché.
    ...(benefitFacts ? [{ role: "system" as const, content: benefitFacts }] : []),
    // En temporada, la consulta de servicio lleva su propia orden (contestar con
    // la promo) en vez de la de fuera de catálogo (no afirmar nada).
    ...(fueraDeCatalogo && !servicioDeTemporada
      ? [{ role: "system" as const, content: ORDEN_FUERA_DE_CATALOGO }]
      : []),
    ...(ordenDeTemporada ? [{ role: "system" as const, content: ordenDeTemporada }] : []),
    ...(hechoRestricciones
      ? [{ role: "system" as const, content: hechoRestricciones }]
      : []),
    ...(activeDiscount ? [{ role: "system" as const, content: `OFERTA AUTORIZADA Y VIGENTE (fuente determinística): descuento adicional $${(activeDiscount.discountAmountCents / 100).toFixed(2)}, total final $${(activeDiscount.finalTotalCents / 100).toFixed(2)}, condición: ${activeDiscount.condition}. Motivo interno: ${activeDiscount.reason}. No cambies estos valores ni inventes otra oferta.` }] : []),
    ...(pendingDiscount ? [{ role: "system" as const, content: `DESCUENTO AUTORIZADO PENDIENTE DE COTIZACIÓN (fuente determinística): ${pendingDiscount.kind === "percentage" ? `${pendingDiscount.valueCents / 100}%` : `$${(pendingDiscount.valueCents / 100).toFixed(2)}`}, condición: ${pendingDiscount.condition}. No digas que no existe descuento. Se aplicará determinísticamente al generar la próxima cotización; antes de conocer el total no inventes ahorro ni total final.` }] : []),
  ];
  await anotarExposicion("indicacion", ctx.conversation.id, ctx.customerPhone);
  const costumbres = textoDeNeumo("indicacion");
  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...history,
    ...bloquesVolatiles,
    // Lo que Neumo aprendió leyendo chats. Las reglas del negocio mandan sobre esto.
    ...(costumbres ? [{ role: "system" as const, content: `CÓMO CONVERSAR (aprendido de chats reales; si choca con otra regla, manda la otra):\n${costumbres}` }] : []),
    { role: "user", content: userText },
  ];

  // Modelo que produjo la respuesta que se devuelve al cliente. Se actualiza
  // ANTES de cada llamada (no después) para que la auditoría vea quién atendió
  // incluso si esa llamada revienta: interesa saber que ya se había escalado.
  let exactoBarato = turnoExactoBarato(ctx.conversation.id, faseOperativa);
  let modeloUsado = modeloDelTurno(0, faseOperativa, exactoBarato, ctx.customerPhone);
  let llamadasDeHerramienta = 0;
  let llamadasDuplicadas = 0;
  let falloEnLoop = false;
  /** El error del proveedor, si lo hubo. Decide el texto final del turno. */
  let falloDelProveedor: unknown = null;
  /** El último error de una llamada al modelo, sea de quien sea: es la causa que se le dice a soporte. */
  let ultimoError: unknown = null;

  // LA VUELTA FORZADA TIENE SU PROPIA RONDA (conv 13635, 1-sep). Producción
  // corre con 3 rondas: el modelo gastó la 1 en buscar_llanta, la 2 en
  // preparar_opciones y en la 3 escribió texto; el recordatorio «te faltó
  // generar_cotizacion» se anotó, hizo `continue`… y el `for` ya no tenía
  // ronda para ejecutarlo. Cayó al rescate, que redactó «Le preparo la
  // cotización… total $342.08» sin cotización. El recordatorio no puede
  // consumir la ronda que necesita para cumplirse: se le suma una.
  let rondasDelTurno = config.openai.maxToolIterations;
  /** Cada llamada del turno con su resultado ENTERO (la huella del guardián lo corta). */
  const llamadasDelTurno: { herramienta: string; resultado: string }[] = [];
  for (let iteration = 0; iteration < rondasDelTurno; iteration += 1) {
    modeloUsado = modeloDelTurno(iteration, faseOperativa, exactoBarato, ctx.customerPhone);
    const gpt5 = modeloUsado.startsWith("gpt-5");
    const reasoningEffort = chatReasoningEffort(modeloUsado, tools.length > 0);
    // Un 429, un 500 o un timeout de OpenAI NO tumban el turno: se sale del
    // bucle y manda el rescate de abajo, que reintenta una sola vez con el
    // modelo de escalación y sin herramientas. Antes esta excepción subía
    // hasta el pipeline y el cliente no recibía nada.
    let response: ChatCompletion;
    try {
      response = await completarChat(openai, {
        model: modeloUsado,
        messages,
        ...(tools.length > 0 ? { tools, tool_choice: "auto" as const } : {}),
        ...(tools.length > 0 ? { parallel_tool_calls: false } : {}),
        max_completion_tokens: config.openai.maxTokens,
        ...(gpt5 ? {
          // Chat Completions de GPT-5.5 solo acepta tools con `none`.
          reasoning_effort: reasoningEffort!,
          verbosity: "low" as const,
          prompt_cache_retention: "24h" as const,
        } : {}),
      }, { esfuerzo: esfuerzoDelVendedor(modeloUsado), cache: "vendedor" });
    } catch (error) {
      falloEnLoop = true;
      ultimoError = error;
      // De quién fue el fallo cambia lo que recibe el cliente al final del
      // turno: ver `domain/falloDelProveedor.ts` y el cierre de esta función.
      if (esFalloDelProveedor(error)) falloDelProveedor = error;
      console.warn(
        `⚠️ La llamada al modelo falló en la ronda ${iteration + 1}:`,
        error instanceof Error ? error.message : error,
      );
      break;
    }
    // Si Claude falló y contestó el respaldo, el turno se cobra a quien contestó
    // y `ai_runs.tools` dice por qué (`respaldo_claude:<motivo>`).
    modeloUsado = modeloQueAtendio(response, modeloUsado);
    const respaldoDeLaRonda = marcaDelRespaldo(response);
    if (respaldoDeLaRonda && !usedTools.includes(respaldoDeLaRonda)) usedTools.push(respaldoDeLaRonda);
    inputTokens += response.usage?.prompt_tokens ?? 0;
    outputTokens += response.usage?.completion_tokens ?? 0;
    cachedInputTokens += response.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    cacheWriteTokens += tokensEscritosEnCache(response);
    cacheWrite1hTokens += tokensEscritosEnCache1h(response);
    reasoningTokens += response.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
    const message = response.choices[0]?.message;
    if (!message) {
      falloEnLoop = true;
      break;
    }

    // La red de seguridad del canary: el barato SOLO enruta. Texto libre es
    // prosa comercial (del principal); una herramienta con efectos firma cosas.
    // En los dos casos se descarta lo del barato SIN ejecutar nada y la MISMA
    // ronda se repite con el principal. `exactoBarato` se apaga, así que esto
    // ocurre a lo sumo una vez por turno. Los tokens del intento descartado
    // quedan sumados: son costo real del turno.
    if (exactoBarato && iteration < 2 && modeloUsado === config.openai.exactToolModel) {
      const primeraCall = message.tool_calls?.[0];
      const motivo = !message.tool_calls?.length
        ? "texto"
        : primeraCall?.type === "function" && HERRAMIENTAS_CON_EFECTOS.has(primeraCall.function.name)
          ? primeraCall.function.name
          : null;
      if (motivo) {
        usedTools.push(`escalado_a_cerebro:${motivo}`);
        exactoBarato = false;
        iteration -= 1;
        continue;
      }
    }
    messages.push(message);

    if (!message.tool_calls?.length) {
      // ¿La obligación determinística del turno quedó sin cumplir? Una vuelta
      // más, con el recordatorio pegado al final, y de nuevo el control.
      const debeCotizar = (pidioCotizar || cantidadCambia || ctx.aceptoCotizacion || ctx.recomendacionEntregada)
        && !ctx.medidaSinConfirmar && !menuContestadoSinElegir
        && !usedTools.includes("generar_cotizacion");
      const debeNotificar = pidioHumano && !usedTools.includes("notificar_vendedor");
      const debeBuscarPorAro = aroDelTurno !== null
        && !["buscar_por_aro_y_tipo", "buscar_llanta", "fitment_vehiculo", "buscar_aros"].some((h) => usedTools.includes(h));
      // SIN STOCK EXACTO Y CON EQUIVALENTES DE VERDAD, LA LÁMINA SALE (V3a,
      // 28-sep): el modelo escribió «¿Le muestro las opciones equivalentes?»
      // con la KR608 245/70R16 en la mano. Ver `domain/equivalentesPorMostrar.ts`.
      const equivalentesPendientes = obligacionDeMostrarEquivalentes(llamadasDelTurno);
      const debeMostrarEquivalentes = !debeCotizar && !debeNotificar && equivalentesPendientes !== null;
      if ((debeCotizar || debeNotificar || debeMostrarEquivalentes || debeBuscarPorAro) && !vueltaForzadaUsada && !ctx.consultaFueraDeCatalogo) {
        vueltaForzadaUsada = true;
        rondasDelTurno += 1;
        usedTools.push(`vuelta_forzada:${debeCotizar ? "cotizar" : debeNotificar ? "notificar" : debeMostrarEquivalentes ? "mostrar_equivalentes" : "buscar_aro"}`);
        messages.push({
          role: "system",
          content: debeCotizar
            ? "TE FALTÓ LA OBLIGACIÓN DEL TURNO: el cliente pidió la cotización (o fijó una cantidad nueva) y no llamaste generar_cotizacion. Llámala AHORA con el producto recomendado vigente y la cantidad dicha (4 si no dijo). No escribas texto final sin la herramienta."
            : debeNotificar
              ? "TE FALTÓ LA OBLIGACIÓN DEL TURNO: el cliente pidió hablar con una persona y no llamaste notificar_vendedor. Llámala AHORA con un resumen accionable. No escribas texto final sin la herramienta."
              : debeMostrarEquivalentes
              ? equivalentesPendientes!.recordatorio
              : `TE FALTÓ LA OBLIGACIÓN DEL TURNO: el cliente dio el aro ${aroDelTurno} y no buscaste nada. Llama buscar_por_aro_y_tipo AHORA y muéstrale opciones con preparar_opciones. No escribas texto final sin haber mostrado algo.`,
        });
        continue;
      }
      const text = message.content?.trim();
      await logAiRun({
        conversationId: ctx.conversation.id,
        stage: ctx.conversation.stage,
        promptVersionId: stagePrompt.id,
        model: modeloUsado,
        latencyMs: Date.now() - startedAt,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        cacheWriteTokens,
        cacheWrite1hTokens,
        reasoningTokens,
        iterations: iteration + 1,
        route: rutaCanary(ctx.conversation.stage === "cotizacion_enviada" || ctx.conversation.stage === "seguimiento_venta" ? "routine_stage" : "commercial", ctx.customerPhone),
        tools: usedTools,
      });
      return withDiscountNotice(text || "Disculpa, ¿me repites por favor?", ctx, activeDiscount, pendingDiscount);
    }

    for (const call of message.tool_calls) {
      if (call.type !== "function") continue;
      llamadasDeHerramienta += 1;
      usedTools.push(call.function.name);
      const signature = `${call.function.name}:${call.function.arguments.trim()}`;
      const tool = localTools.find((candidate) => candidate.function.name === call.function.name);
      const repetida = executedCalls.has(signature);
      if (repetida) llamadasDuplicadas += 1;
      // La primera repetición idéntica se RESPONDE con el resultado original:
      // el modelo la repite porque quiere el dato, y regañarlo lo dejaba
      // insistiendo hasta chocar el tope de iteraciones (T115 H09, 31-ago,
      // mini: 8 rondas y rescate por re-buscar la misma medida). A la segunda
      // repetición sí es un bucle y se le corta.
      const result = repetida
        ? (llamadasDuplicadas <= 1 && resultadosPorFirma.has(signature)
            ? resultadosPorFirma.get(signature)!
            : JSON.stringify({ error: "Esta misma herramienta con los mismos argumentos ya se ejecutó en este turno. Usa el resultado anterior y responde ahora; no la repitas." }))
        : tool
          ? await tool.execute(parseArguments(call.function.arguments))
          : JSON.stringify({ error: `Tool desconocida: ${call.function.name}` });
      executedCalls.add(signature);
      if (!repetida) resultadosPorFirma.set(signature, result);
      llamadasDelTurno.push({ herramienta: call.function.name, resultado: result });
      messages.push({ role: "tool", tool_call_id: call.id, content: result });
      // La huella del turno, para el Ángel Guardián: qué se buscó y qué volvió.
      (ctx.toolTrace ??= []).push({
        herramienta: call.function.name,
        argumentos: call.function.arguments.slice(0, 300),
        resultado: result.slice(0, 500),
      });
      if (call.function.name === "enviar_comparacion") ctx.comparedThisTurn = true;
      const exact = exactToolReply(result);
      // El atajo del texto exacto NO puede saltarse la obligación del turno:
      // T115 Q06 (31-ago), «Mándame una cotización» terminó en el menú de
      // opciones porque preparar_opciones devolvió mensaje exacto y el turno
      // se fue por aquí sin pasar por la vuelta forzada.
      const obligacionPendiente =
        ((pidioCotizar || cantidadCambia || ctx.aceptoCotizacion || ctx.recomendacionEntregada)
          && !ctx.medidaSinConfirmar && !menuContestadoSinElegir
          && !usedTools.includes("generar_cotizacion"))
        || (pidioHumano && !usedTools.includes("notificar_vendedor"));
      if (exact && obligacionPendiente && !vueltaForzadaUsada && !ctx.consultaFueraDeCatalogo) {
        // El recordatorio NO se mete aquí: los resultados de herramientas
        // deben seguir pegados al mensaje del asistente. Se anota y se
        // agrega al terminar el bloque de llamadas.
        vueltaForzadaUsada = true;
        rondasDelTurno += 1;
        recordatorioDeObligacion =
          "OBLIGACIÓN PENDIENTE: el cliente pidió explícitamente cotización/persona y todavía no llamaste "
          + "la herramienta que la cumple (generar_cotizacion / notificar_vendedor). Llámala AHORA — el "
          + "texto de opciones que ya salió no reemplaza lo pedido.";
        usedTools.push("vuelta_forzada:atajo_exacto");
        continue;
      }
      if (exact) {
        await logAiRun({
          conversationId: ctx.conversation.id,
          stage: ctx.conversation.stage,
          promptVersionId: stagePrompt.id,
          model: modeloUsado,
          latencyMs: Date.now() - startedAt,
          inputTokens,
          outputTokens,
          cachedInputTokens,
          cacheWriteTokens,
          cacheWrite1hTokens,
          reasoningTokens,
          iterations: iteration + 1,
          route: rutaCanary("exact_tool_reply", ctx.customerPhone),
          tools: usedTools,
        });
        // EL TEXTO FIJO TERMINA EL TURNO AQUÍ, y con él se iba lo demás que preguntó:
        // el 23-dic el modelo ya había contestado lo del velocímetro y salió solo la
        // lista con precios. Lo que el sistema ya sabe contestar viaja con la lista.
        const completo = await conLoQueElTextoFijoCalla(ctx.conversation, exact, userText, loQuePregunta?.tecnica ?? null, call.function.arguments)
          .catch((error) => { console.error("⚠️ No se pudo completar el texto fijo:", error); return exact; });
        return withDiscountNotice(completo, ctx, activeDiscount, pendingDiscount);
      }
    }
    if (recordatorioDeObligacion) {
      messages.push({ role: "system", content: recordatorioDeObligacion });
      recordatorioDeObligacion = null;
    }
  }

  // RESCATE (5-ago): agotar las 8 rondas era la causa #1 del «tuve un problema
  // procesando» (7 casos en producción — el modelo se quedaba en bucle con una
  // herramienta que fallaba). Antes de rendirse, una última llamada SIN
  // herramientas lo obliga a responder al cliente con lo que ya averiguó.
  // ESCALACIÓN (7-ago): el rescate corría con el mismo modelo que acababa de
  // atascarse 8 veces; ahora es el turno del superior, con todo el contexto.
  // PRESUPUESTO DEL RESCATE (16-ago): en los modelos de razonamiento,
  // `max_completion_tokens` cubre el razonamiento Y la salida visible. El
  // rescate es la llamada con MÁS contexto del turno (system + hechos + hasta
  // 30 mensajes + 8 rondas de assistant/tool) y corría con el mismo tope de
  // 2048 y `reasoning_effort: medium`. Si el razonamiento se comía el
  // presupuesto, `content` volvía vacío y el código caía directo en la
  // disculpa que este bloque existe para evitar. Ahora el tope es holgado y,
  // si aun así vuelve cortado o vacío, hay un segundo intento sin razonamiento.
  const MAX_RESCATE = Math.max(config.openai.maxTokens, 4096);
  try {
    modeloUsado = config.openai.escalationModel;
    const gpt5 = modeloUsado.startsWith("gpt-5");
    const reasoningEffort = chatReasoningEffort(modeloUsado, false, true);
    const mensajesDeRescate: ChatCompletionMessageParam[] = [
      ...messages,
      {
        role: "system",
        content:
          "Se acabaron los intentos con herramientas. Responde AHORA al cliente con lo que ya sabes de esta conversación: si tienes opciones o precios de las herramientas, dilos; si algo falló, avanza por otro camino (pide el dato que falte o deriva al asesor). Prohibido disculparte por 'problemas procesando' y prohibido pedir que repita el mensaje. "
          // Conv 13635 (1-sep): este rescate escribió «Le preparo la cotización
          // por 4 WINRUN R380… total $342.08» sin que ninguna cotización
          // existiera. El rescate no tiene herramientas: no puede prometer lo
          // que solo una herramienta genera.
          + "Y PROHIBIDO anunciar, prometer o describir una cotización («le preparo la cotización», «cotización por 4 llantas», un total) si en este turno NO se ejecutó generar_cotizacion: la cotización la genera la herramienta, no tu texto. En ese caso di lo que sí es cierto (la llanta recomendada y su precio unitario) y cierra, en un mensaje aparte con '---', con UNA pregunta directa de cotizar: «¿Le cotizo la <llanta> en <medida>?».",
      },
    ];
    const rescate = await completarChat(openai, {
      model: modeloUsado,
      messages: mensajesDeRescate,
      max_completion_tokens: MAX_RESCATE,
      // Claude exige la lista de herramientas si el turno ya las usó, y sus
      // bloques de razonamiento solo valen con la MISMA lista: se manda igual
      // y se le prohíbe llamarlas. A OpenAI se le sigue mandando sin ellas.
      ...(esModeloClaude(modeloUsado) && tools.length > 0 ? { tools, tool_choice: "none" as const } : {}),
      ...(gpt5 ? {
        reasoning_effort: reasoningEffort!,
        verbosity: "low" as const,
        prompt_cache_retention: "24h" as const,
      } : {}),
    }, { esfuerzo: esfuerzoDelVendedor(modeloUsado), cache: "vendedor" });
    modeloUsado = modeloQueAtendio(rescate, modeloUsado);
    const respaldoDelRescate = marcaDelRespaldo(rescate);
    if (respaldoDelRescate && !usedTools.includes(respaldoDelRescate)) usedTools.push(respaldoDelRescate);
    inputTokens += rescate.usage?.prompt_tokens ?? 0;
    outputTokens += rescate.usage?.completion_tokens ?? 0;
    cachedInputTokens += rescate.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    cacheWriteTokens += tokensEscritosEnCache(rescate);
    cacheWrite1hTokens += tokensEscritosEnCache1h(rescate);
    reasoningTokens += rescate.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
    let texto = rescate.choices[0]?.message?.content?.trim();
    // Segundo intento SIN razonamiento. `finish_reason: "length"` significa que
    // el presupuesto se agotó antes de escribir nada visible; sin razonamiento
    // todo el tope va a la respuesta, que es lo único que hace falta aquí.
    if (!texto && gpt5) {
      const cortado = rescate.choices[0]?.finish_reason;
      console.warn(`⚠️ El rescate volvió sin texto (finish_reason: ${cortado ?? "?"}); reintento sin razonamiento.`);
      const segundo = await completarChat(openai, {
        model: modeloUsado,
        messages: mensajesDeRescate,
        max_completion_tokens: MAX_RESCATE,
        reasoning_effort: "none" as const,
        verbosity: "low" as const,
        prompt_cache_retention: "24h" as const,
      });
      inputTokens += segundo.usage?.prompt_tokens ?? 0;
      outputTokens += segundo.usage?.completion_tokens ?? 0;
      cachedInputTokens += segundo.usage?.prompt_tokens_details?.cached_tokens ?? 0;
      reasoningTokens += segundo.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
      texto = segundo.choices[0]?.message?.content?.trim();
    }
    if (texto) {
      // Llegar al límite no implica estar en bucle. Con el límite operativo de
      // tres, «buscar medida → ampliar catálogo → avisar al asesor» es una
      // cadena sana que solo necesita la ronda final de redacción. Se registra
      // como error únicamente si hubo fallo real o repetición de herramientas.
      const cadenaSanaFinalizada = !falloEnLoop
        && llamadasDuplicadas === 0
        && llamadasDeHerramienta === config.openai.maxToolIterations;
      await logAiRun({
        conversationId: ctx.conversation.id,
        stage: ctx.conversation.stage,
        promptVersionId: stagePrompt.id,
        model: modeloUsado,
        latencyMs: Date.now() - startedAt,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        cacheWriteTokens,
        cacheWrite1hTokens,
        reasoningTokens,
        iterations: config.openai.maxToolIterations + 1,
        route: rutaCanary(cadenaSanaFinalizada ? "tool_chain_finalized" : "rescue", ctx.customerPhone),
        tools: usedTools,
        error: cadenaSanaFinalizada ? undefined : "max_iterations_salvaged",
      });
      return withDiscountNotice(texto, ctx, activeDiscount, pendingDiscount);
    }
  } catch (error) {
    ultimoError = error;
    // El rescate también puede ser el que descubre que el proveedor está caído
    // (el bucle agotó las rondas y recién acá OpenAI contesta 429).
    if (falloDelProveedor === null && esFalloDelProveedor(error)) falloDelProveedor = error;
    console.warn("⚠️ Rescate sin herramientas falló:", error instanceof Error ? error.message : error);
  }

  await logAiRun({
    conversationId: ctx.conversation.id,
    stage: ctx.conversation.stage,
    promptVersionId: stagePrompt.id,
    model: modeloUsado,
    latencyMs: Date.now() - startedAt,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheWriteTokens,
    cacheWrite1hTokens,
    reasoningTokens,
    iterations: config.openai.maxToolIterations + 1,
    route: "failed",
    tools: usedTools,
    error: "max_iterations_or_empty_response",
  });
  // EL TURNO SE QUEDÓ SIN RESPUESTA: soporte se entera EN EL MOMENTO (24-nov).
  // Hasta hoy esto dejaba una alerta en el panel y nada más: el 24-nov el
  // crédito de OpenAI se acabó a las 16:35, 13 chats recibieron la disculpa de
  // abajo y Manuel lo supo más de una hora después. No se espera al aviso: el
  // cliente no tiene por qué esperar a que salga un push.
  ctx.turnoFallido = true;
  void reportarFalloDelBot({
    error: falloDelProveedor ?? ultimoError ?? new Error("El modelo no devolvió una respuesta (rondas agotadas o texto vacío)"),
    conversationId: ctx.conversation.id,
    puerta: "agente",
  });
  // SI EL QUE SE CAYÓ FUE EL PROVEEDOR, NO SE LE PIDE AL CLIENTE QUE REPITA.
  //
  // 11-sep 08:34: la cuenta de OpenAI se quedó sin créditos y dos clientes con
  // la conversación viva recibieron «¿Me lo repites por favor?» (convs 18596 y
  // 18843). Repetir ahí garantiza el mismo error otra vez, y el cliente se
  // queda con dos mensajes de disculpa en lugar de uno. Dos minutos después el
  // bot se apagó y esos chats quedaron sin nadie.
  //
  // Se le dice la verdad y se llama a un humano, que es lo único que puede
  // resolverlo. La disculpa con «repite» queda para cuando el fallo es
  // nuestro: ahí el segundo intento sí puede salir bien.
  if (falloDelProveedor !== null) {
    console.error(
      `🚨 Proveedor de IA caído en la conv ${ctx.conversation.id}:`,
      falloDelProveedor instanceof Error ? falloDelProveedor.message : falloDelProveedor,
    );
    await createBotAlert({
      conversationId: ctx.conversation.id,
      cycle: ctx.conversation.current_cycle,
      type: "proveedor_ia_caido",
      priority: "critical",
      summary: "El proveedor de IA no responde: el bot no puede contestar",
      exactReason:
        `La llamada al modelo falló con un error del proveedor: `
        + `${falloDelProveedor instanceof Error ? falloDelProveedor.message : String(falloDelProveedor)}. `
        + "Al cliente se le avisó y se le pasó a un asesor; NO se le pidió repetir el mensaje.",
      suggestedAction:
        "Revisa el saldo y el estado de la cuenta de OpenAI. Mientras tanto, contesta a mano este chat.",
      // Una sola alerta por conversación y ciclo: si el proveedor está caído,
      // van a caer muchos turnos y no sirve una alerta por cada uno.
      dedupeKey: `proveedor_caido:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
    }).catch(() => undefined);
    return "Disculpe, en este momento tengo un problema técnico para responderle. Ya le avisé a un asesor para que le atienda directamente por aquí. 🤝";
  }
  return "Disculpa, tuve un problema procesando tu mensaje. ¿Me lo repites por favor?";
}

export interface AgentSalesFacts {
  tireSize: string | null;
  vehicle: string | null;
  vehicleYear: number | null;
  selectedProductCode: string | null;
  selectedQuantity: number | null;
  nearestStore: string | null;
  visitDate: Date | null;
  /** «de 4 a 5 pm»: la hora que dijo el cliente, para no inventarle otra. */
  visitTimeLabel: string | null;
  customerCommitment: string | null;
  /** Última cotización del ciclo — evita mandar dos números para la misma compra. */
  lastQuote: { number: string; total: number; minutesAgo: number; detalle: string | null; medida: string | null } | null;
  /** Las medidas que hoy se le pueden cotizar. Ver services/medidasDelPedido. */
  medidasDelPedido?: string[];
  /**
   * Escalones (premium/equilibrada/económica) de la ÚLTIMA pieza de opciones
   * del ciclo, guardados por preparar_opciones en la metadata del mensaje.
   * Es lo que permite entregar «la más barata» al turno siguiente sin volver
   * a buscar (cierre por preferencia, reunión 25-ago). Opcional: los tests
   * viejos y los ciclos sin pieza de opciones no lo traen.
   */
  escalones?: Escalones | null;
  /**
   * La lista de la última lámina en el orden en que el cliente la vio
   * (`domain/listaMostrada.ts`, chat 3246): «la N» se lee de aquí, no de los escalones.
   */
  listaMostrada?: unknown;
  /**
   * ¿La medida de trabajo la dio el cliente (escrita, foto o link) o la dedujo
   * el bot por vehículo/aro? `false` bloquea la cotización hasta que la mande
   * (Manuel, 1-sep, conv 13862). Opcional para los mocks viejos: solo un
   * `false` explícito activa el candado.
   */
  medidaConfirmadaPorCliente?: boolean;
  /**
   * El aro que el cliente escribió («rin 14»), si no dio medida (conv 3,
   * 7-sep). Con aro, las opciones son SUYAS: elegir una la cotiza con la
   * medida de esa opción. Ver domain/medidaConfirmada.aroDadoPorElCliente.
   */
  aroDelCliente?: number | null;
  /** Los códigos de la última lámina de opciones del ciclo, en orden. */
  codigosDeLaVitrina?: string[];
  /**
   * Lo que se sabe de la compra del ciclo anterior (conv 469, 21-nov): con una
   * venta ganada, el bot no le vuelve a pedir la medida y pasa al asesor las
   * preguntas por el pedido. Ver domain/fichaDelCicloAnterior.ts.
   */
  fichaDelCicloAnterior?: FichaDelCicloAnterior | null;
}

// `detalleDeItems` vive en domain/detalleDeCotizacion.ts (también lo usa la ficha del ciclo anterior).
export { detalleDeItems };

/** Las medidas escritas en una lista de entrantes, cada una leída de su hecho `medida_escrita`. */
function escritasEn(contenidos: readonly string[] | undefined, hechos: readonly unknown[] | undefined): string[] {
  const filas = (contenidos ?? []).map((content, i) =>
    ({ content, metadata: { ...(hechos?.[i] != null ? { medida_escrita: hechos[i] } : {}) } }));
  // Las filas vienen de la más nueva a la más vieja: la medida de una pregunta anterior no cuenta.
  return [...new Set(sinMedidasAjenas(filas).flatMap((fila) => medidasDelMensaje(fila)))];
}

/** Exportada para pruebas: los hechos determinísticos que frenan al modelo (anti-duplicado, medida, cantidad). */
export async function getAgentSalesFacts(conversationId: number): Promise<AgentSalesFacts> {
  const [row] = await sql<{
    tire_size: string | null; vehicle: string | null; vehicle_year: number | null;
    current_cycle: number;
    selected_product_code: string | null; selected_quantity: number | null;
    nearest_store: string | null; visit_date: Date | null; visit_time_label: string | null;
    customer_commitment: string | null;
    inbound_messages: string[];
    last_quote_number: string | null; last_quote_total: string | number | null;
    last_quote_at: Date | null; last_quote_items: unknown;
    escalones: Escalones | null;
    lista_mostrada: unknown;
    codigos: unknown;
    todas_entrantes: string[];
    hechos_del_ciclo: unknown[];
    hechos_de_todas: unknown[];
  }[]>`
    select c.tire_size, c.vehicle, c.vehicle_year, c.current_cycle, c.selected_product_code,
      c.selected_quantity, c.nearest_store, c.visit_date, c.visit_time_label,
      c.customer_commitment,
      q.quote_number as last_quote_number, q.total as last_quote_total,
      q.created_at as last_quote_at, q.items as last_quote_items,
      o.escalones, o.lista_mostrada, t.todas_entrantes, t.hechos_de_todas,
      coalesce(array_agg(m.content order by m.created_at desc) filter (where m.id is not null), '{}') as inbound_messages,
      coalesce(jsonb_agg(m.metadata->'medida_escrita' order by m.created_at desc) filter (where m.id is not null), '[]'::jsonb) as hechos_del_ciclo
    from conversations c
    left join lateral (
      select quote_number, total, created_at, items from quotes
      where conversation_id=c.id and cycle=c.current_cycle
      order by created_at desc limit 1
    ) q on true
    left join lateral (
      select metadata->'escalones' as escalones, metadata->'lista' as lista_mostrada, metadata->'codes' as codigos from messages
      where conversation_id=c.id and cycle=c.current_cycle
        and metadata->>'piece'='options'
      order by created_at desc limit 1
    ) o on true
    left join lateral (
      -- TODOS los ciclos: el cliente que vuelve ya dio su medida en la visita
      -- anterior y no tiene por qué repetirla (ver domain/medidaConfirmada).
      select coalesce(array_agg(content order by created_at desc), '{}') as todas_entrantes,
        coalesce(jsonb_agg(metadata->'medida_escrita' order by created_at desc), '[]'::jsonb) as hechos_de_todas
      from messages where conversation_id=c.id and direction='inbound' ${soloLoDelTurno()}
    ) t on true
    left join messages m on m.conversation_id=c.id and m.cycle=c.current_cycle
      and m.direction='inbound' ${soloLoDelTurno("m")}
    where c.id=${conversationId}
    group by c.id, q.quote_number, q.total, q.created_at, q.items, o.escalones, o.lista_mostrada, o.codigos, t.todas_entrantes, t.hechos_de_todas
  `;
  const inferredYear = row?.vehicle_year ?? row?.inbound_messages
    .map(extractVehicleYear).find((value): value is number => value !== null) ?? null;
  return {
    tireSize: row?.tire_size ?? null,
    // La ficha coincide con algo que escribió (cualquier visita), o escribió
    // una medida completa en ESTE ciclo aunque la ficha tenga otra o nada:
    // lo escrito no se le vuelve a pedir (familia 2-H, 28-sep). Se le pregunta
    // al HECHO de cada mensaje (`medida_escrita`, familia 3, 19-oct); el
    // comparador pelado queda para formatos que ningún lector entiende (205R16C).
    medidaConfirmadaPorCliente: !medidaSinConfirmar({
      tireSize: row?.tire_size ?? null,
      escritasEnElCiclo: escritasEn(row?.inbound_messages, row?.hechos_del_ciclo),
      escritasEnTodas: escritasEn(row?.todas_entrantes, row?.hechos_de_todas),
      aroDelCliente: null,
    }) || medidaConfirmadaPorCliente(row?.tire_size ?? null,
      sinMedidasAjenas((row?.todas_entrantes ?? []).map((content) => ({ content }))).map((m) => m.content)),
    // Solo el aro de ESTE ciclo: el de una visita anterior puede ser de otro carro.
    aroDelCliente: aroDadoPorElCliente([...(row?.inbound_messages ?? [])].reverse()),
    codigosDeLaVitrina: Array.isArray(row?.codigos) ? row.codigos.map(String) : [],
    medidasDelPedido: await medidasDelPedido(conversationId, row?.current_cycle ?? 1),
    vehicle: row?.vehicle ?? null,
    vehicleYear: inferredYear,
    selectedProductCode: row?.selected_product_code ?? null,
    selectedQuantity: cantidadValidaDeLaFicha(row?.selected_quantity),
    nearestStore: row?.nearest_store ?? null,
    visitDate: row?.visit_date ?? null,
    visitTimeLabel: row?.visit_time_label ?? null,
    customerCommitment: row?.customer_commitment ?? null,
    lastQuote: row?.last_quote_number && row.last_quote_at
      ? {
          number: row.last_quote_number,
          total: Number(row.last_quote_total ?? 0),
          minutesAgo: Math.round((Date.now() - row.last_quote_at.getTime()) / 60_000),
          detalle: detalleDeItems(row.last_quote_items),
          medida: (Array.isArray(row.last_quote_items) ? row.last_quote_items : [])[0]?.sizeLabel ?? null,
        }
      : null,
    escalones: row?.escalones ?? null,
    listaMostrada: row?.lista_mostrada ?? null,
    fichaDelCicloAnterior: await leerFichaDelCicloAnterior(conversationId),
  };
}

/** Exportada para pruebas: el bloque de sistema que aplica venta-primero sobre hechos de la base. */
export function salesFactsPrompt(facts: AgentSalesFacts, resumedFromHuman = false): string {
  // Cada línea dice el dato Y la pregunta que ese dato mata. El informe del
  // guardián de la semana del 14-ago mostró que «no vuelvas a preguntar un dato
  // listado aquí» (la instrucción genérica de abajo) no bastaba: el modelo
  // volvía a pedir la medida con la medida en pantalla, y «¿se la cotizo por
  // 4?» con la cantidad registrada. La prohibición pegada al dato sí se cumple.
  const lines = [
    facts.tireSize ? `Medida confirmada: ${facts.tireSize} — PROHIBIDO volver a pedir medida, aro o foto: ya los tienes.` : null,
    facts.vehicle ? `Vehículo mencionado: ${facts.vehicle}` : null,
    facts.vehicleYear ? `Año ya informado por el cliente: ${facts.vehicleYear}` : null,
    facts.selectedProductCode ? `Producto elegido: ${facts.selectedProductCode}` : null,
    facts.selectedQuantity ? `Cantidad ya confirmada: ${facts.selectedQuantity} — PROHIBIDO preguntar «¿se la cotizo por ${facts.selectedQuantity}?»: esa pregunta ya fue respondida; cotiza.` : null,
    facts.nearestStore ? `Local elegido/recomendado: ${facts.nearestStore} — nómbralo SIEMPRE tal cual; PROHIBIDO escribir otro local o volver a ofrecer «${PREGUNTA_DE_LOCAL}».` : null,
    // Con FECHA y sin fecha son dos hechos distintos, y confundirlos cuesta caro
    // en las dos direcciones. Hasta el 26-ago, cualquier compromiso —aunque
    // fuera solo una hora— imprimía «PROHIBIDO volver a preguntar qué día
    // viene». Probado en el simulador: al cliente que escribió «de 4 a 5 … ese
    // día paso», el modelo, con la pregunta prohibida y sin el dato, se inventó
    // el día: «Listo, jueves de 4 a 5 pm». El cliente nunca dijo jueves.
    facts.visitDate
      ? `Día de visita YA REGISTRADO: ${facts.visitDate.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil", weekday: "long", day: "numeric", month: "long" }).replace(",", "")}${facts.visitTimeLabel ? ` ${facts.visitTimeLabel}` : ""} — PROHIBIDO volver a preguntar qué día viene: ya lo dijo.`
      : facts.visitTimeLabel
        ? `Hora que dijo el cliente: ${facts.visitTimeLabel} — pero el DÍA todavía NO lo dijo. Confírmale la hora y pídele únicamente la fecha.`
        : null,
    facts.customerCommitment
      ? `Lo que escribió el cliente sobre su visita: «${facts.customerCommitment}»`
      : null,
    // El freno directo a la confabulación. El modelo no puede escribir un día
    // que no esté arriba: si no está, es que nadie lo dijo.
    facts.visitDate
      ? null
      : "PROHIBIDO escribir un día de la semana, «mañana» o una fecha para la visita: todavía no hay ninguno registrado. Invéntalo y le confirmas al cliente una cita que no existe.",
    facts.lastQuote
      ? `Cotización YA ENVIADA en este ciclo${facts.lastQuote.detalle ? `: ${facts.lastQuote.detalle}` : ""} por $${facts.lastQuote.total.toFixed(2)}, hace ${facts.lastQuote.minutesAgo} min. Al nombrarla, di ESE contenido: PROHIBIDO atribuirle otra medida, marca o total, y PROHIBIDO escribirle su número al cliente.`
      : null,
    // LA COTIZACIÓN QUE YA NO SIRVE (26-ago, conv 4732). Cuando la medida de
    // trabajo cambió después de cotizar, el número viejo no es «la cotización
    // del cliente»: es de otra llanta. Ahí el bot se quedó tres turnos
    // explicándole al cliente que su cotización no valía y prometiendo la
    // buena «apenas esté lista» — una promesa que nadie iba a cumplir, porque
    // nada la generaba. La salida es una sola y es una herramienta, no una
    // frase: cotizar de nuevo en la medida correcta.
    facts.lastQuote?.medida && (facts.medidasDelPedido?.length ?? 0) > 0
      && !medidaEstaPedida(facts.lastQuote.medida, facts.medidasDelPedido ?? [])
      ? `OJO: la cotización que enviaste es de ${facts.lastQuote.medida} y el cliente está comprando ${(facts.medidasDelPedido ?? []).join(" o ")}. Esa cotización NO le sirve. NO la menciones como válida, NO discutas medidas con él y NUNCA le prometas una cotización «que le paso apenas esté lista»: llama generar_cotizacion AHORA con la llanta correcta — la pieza nueva es la respuesta, no el texto.`
      : null,
    // El cierre de opciones pregunta la preferencia (mejor precio / equilibrada
    // / premium, reunión 25-ago). La respuesta llega en el turno SIGUIENTE, y
    // sin este hecho el modelo ya no tiene los precios de la pieza a mano.
    escalonesLine(facts.escalones ?? null),
  ].filter(Boolean);
  return [
    "HECHOS COMERCIALES CONFIRMADOS (fuente determinística):",
    ...(lines.length ? lines : ["Todavía no hay datos estructurados confirmados."]),
    textoDeLaFicha(facts.fichaDelCicloAnterior),
    "No vuelvas a preguntar un dato listado aquí. Pregunta únicamente lo que falte.",
    facts.nearestStore && facts.visitDate
      ? "Local y visita ya están confirmados. Confirma el plan una sola vez y NO vuelvas a pedir local ni fecha."
      : null,
    // El puente entre entender y registrar: sin esta línea el modelo confirma
    // la visita por escrito y el sistema no se entera (conv. 9878, 24-ago).
    //
    // Va en los DOS casos. Cuando solo cubría «todavía no hay fecha», el
    // simulador cazó el reverso: el cliente reagendó («mejor el 3 de
    // septiembre»), el bot le dijo que sí, y el registro se quedó en el jueves
    // anterior — el modelo no tenía ninguna instrucción para ese turno.
    facts.visitDate
      ? "Si el cliente CAMBIA el día o la hora de su visita, llama agendar_visita en ese mismo turno con los datos nuevos: el registro no se actualiza solo, y confirmarle el cambio por escrito sin llamarla deja al asesor esperándolo el día viejo."
      : "Apenas el cliente diga el DÍA, llama agendar_visita en ese mismo turno con lo que entendiste — aunque lo escriba con faltas («el juebes», «savado») o dé una fecha de calendario («el 3 de septiembre»). Decírselo por escrito NO lo registra.",
    "Si modelo y cantidad ya están confirmados, genera la cotización inmediatamente y después pregunta si está bien; no pidas otra confirmación.",
    // Sin este freno el modelo volvía a cotizar lo mismo cuando el cliente
    // reafirmaba la medida o la cantidad, y el cliente terminaba con dos
    // números distintos para una sola compra.
    facts.lastQuote && facts.lastQuote.minutesAgo < 30
      ? `Ya cotizaste hace ${facts.lastQuote.minutesAgo} min. NO generes otra cotización por el mismo pedido: si el cliente reafirma la medida, el modelo o la cantidad, remítelo a la que ya tiene —por modelo, cantidad y total, nunca por su número— y avanza al cierre (ubicación, visita, asesor). Solo cotiza de nuevo si cambia el producto o la cantidad.`
      : null,
    "Si el cliente ya dio una medida, cotiza con esa medida. No pidas versión, año ni etiqueta del vehículo, y nunca condiciones la cotización a confirmar el auto.",
    // Desde el 6-ago el bot SÍ lee fotos (visión); la instrucción vieja
    // («nunca pidas fotos: no puedes leerlas») ya era falsa y le quitaba un
    // camino para conseguir la medida.
    // Al cliente que ya compró no se le pide la medida de lo que compró: la
    // ficha de arriba lo prohíbe y esta línea no puede decir lo contrario.
    facts.fichaDelCicloAnterior?.resultado === "ganado"
      ? null
      : "Si falta la medida: pídela escrita (ej. 225/65R17) o pide una foto del costado de la llanta — sí puedes leer fotos. Siempre ofreciendo algo concreto en la misma respuesta.",
    resumedFromHuman ? "El asesor devolvió la conversación al bot con un mensaje del cliente pendiente. Responde directamente ese último mensaje y retoma el hilo; nunca lo dejes sin contestar." : null,
  ].filter(Boolean).join("\n");
}

/**
 * Los escalones de la última pieza de opciones, como hecho con instrucción de
 * entrega: si el cliente contesta la pregunta de preferencia («la más barata»,
 * «la del medio», «la mejor»), el turno entrega ESA opción con su precio —
 * sin volver a preguntar nada, que era la familia 2 del guardián.
 */
function escalonesLine(escalones: Escalones | null): string | null {
  if (!escalones) return null;
  const partes = (["premium", "equilibrada", "economica"] as const)
    .map((nivel) => {
      const opcion = escalones[nivel];
      // Las lonas van pegadas a la opción para poder contestar «¿de cuántas
      // lonas es?» en un turno posterior: el dato está en el nombre del
      // fabricante y el bot decía que no lo tenía (convs 16974, 18294, 18880).
      const lonas = opcion?.lonas ? `, ${opcion.lonas} lonas` : "";
      // El precio como se DICE: la cuenta con Black Friday (no existe un c/u), el «c/u» sin ella.
      return opcion ? `${nivel}: ${opcion.nombre} (${precioDeLaOpcionGuardada(politica.promocionDeTemporada, opcion)}, código ${opcion.codigo}${lonas})` : null;
    })
    .filter(Boolean);
  if (!partes.length) return null;
  // La regla «una cuenta no se dice como c/u» vive UNA vez, en el playbook de la promo.
  return `Escalones de la última pieza de opciones enviada — ${partes.join("; ")}. Cuando ahí diga las lonas, es un dato REAL del producto y se responde con él; no digas que no lo tienes. Si el cliente responde su preferencia («mejor precio», «la más barata», «equilibrada», «la del medio», «premium», «la mejor»), entrega LA opción de ese escalón con su precio (si lo es, la cuenta) y en ESE MISMO turno llama generar_cotizacion con su código y 4 llantas (o la cantidad que haya dicho): contestar el menú ES pedir la cotización — PROHIBIDO ofrecerla o pedir permiso, PROHIBIDO volver a preguntarle qué prefiere o si necesita una recomendación.`;
}

function withDiscountNotice(
  text: string,
  ctx: AgentContext,
  active: Awaited<ReturnType<typeof getActiveDiscountOffer>>,
  pending: Awaited<ReturnType<typeof getPendingDiscountRule>>,
): string {
  const target = active?.notificationMode === "next_message" && !active.notifiedAt
    ? { source: "offer" as const, id: active.id, message: discountOfferMessage(active) }
    : pending?.notificationMode === "next_message" && !pending.notifiedAt
      ? { source: "pending" as const, id: pending.id, message: pendingDiscountNoticeMessage(pending) }
      : null;
  if (!target) return text;
  ctx.discountNotice = { source: target.source, id: target.id };
  return /descuento|cotizaci[oó]n .*−|ahorras/i.test(text)
    ? text
    : `${text.trim()}\n\nY adicionalmente: ${target.message}`;
}

function exactToolReply(result: string): string | null {
  try {
    const parsed = JSON.parse(result) as { mensaje_para_enviar?: unknown };
    return typeof parsed.mensaje_para_enviar === "string"
      ? parsed.mensaje_para_enviar.trim()
      : null;
  } catch {
    return null;
  }
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
