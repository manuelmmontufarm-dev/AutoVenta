/**
 * TODO LO QUE SALE HACIA UN CLIENTE PASA POR AQUÍ.
 *
 * Hasta hoy la cadena de candados vivía suelta en `index.ts`, línea tras línea,
 * y su orden lo sostenía nada más que el orden de esas líneas. Eso tenía dos
 * agujeros, los dos reales:
 *
 * 1. `sendCustomerText` se llama desde CUATRO sitios. `index.ts` corría los
 *    ocho candados; `resumeBot` —que llama al MISMO `runAgent` con las MISMAS
 *    herramientas cuando el bot retoma un chat que atendió un humano— corría
 *    UNO. La fuga del JSON crudo que se tapó el 27-ago seguía viva por esa
 *    puerta, y el aviso de stock corto no salía nunca.
 * 2. La prueba que vigilaba el orden leía `index.ts` COMO TEXTO y comparaba
 *    posiciones con `indexOf`. Vigilaba una sola de las cuatro puertas, y no se
 *    enteraba de que las otras no llamaban a nada.
 *
 * Aquí el orden es un dato: `PASOS`, una lista que se puede leer y probar. La
 * puerta dice de qué TIPO es lo que va a salir y la lista decide qué pasos le
 * tocan — no si hay candados o no.
 *
 * EL PORQUÉ DEL ORDEN, que es lo que no se puede perder al moverlo de sitio:
 * los candados deterministas corren DESPUÉS del Ángel Guardián porque **el
 * guardián es el último que reescribe**. Un candado que corre antes de quien
 * reescribe no es un candado — el 26-ago (conv 11061) la corrección del
 * guardián volvió a prometer «4 × KENDA KR203 … $262.60» cuando había 3,
 * borrando el aviso que un candado anterior ya había pegado.
 */
import { seguimientoSinContenido } from "../domain/followUpMessages.js";
import { alternativaDelCatalogo, borradorNiegaElStock, CATEGORIAS_CON_ALTERNATIVA, type AlternativaDelCatalogo } from "./alternativaDelCatalogo.js";
import { fraseDelAvisoEn, ORACION_DE_MEDIDAS_DISTINTAS } from "../domain/avisoDeMedidas.js";
import { preguntaElDia } from "../domain/customerCommitment.js";
import { hayQueElegirLocal, preguntaElLocal } from "../domain/storeSelection.js";
import { elClienteDijoQueAvisa, pidioTiempo } from "../domain/clientePosterga.js";
import { sinRepartoInventado } from "../domain/porcentajeDeUso.js";
import { todasLasLineas } from "../domain/tireTypes.js";
import { dondeEstaElClienteSegunLoDicho, porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import { afirmaQueAviso, prometeConsultar, sinAvisoInventado } from "../domain/avisoAlAsesor.js";
import { avisoRegistradoEnElTurno, registrarConsultaPrometida } from "./avisoAlAsesor.js";
import type { Stage } from "./conversations.js";
import { lastOutboundText } from "./conversations.js";
import { esAcuseSimple, esPreguntaCualLeCotizo, preguntaCualLeCotizo } from "../domain/ofertaAceptada.js";
import { ofertaEnElTexto, type OfertaDeCotizar } from "../domain/ofertaVigente.js";
import { applyOutboundGuard } from "./outboundGuard.js";
import { revisarConGuardian, type HuellaHerramienta, type RevisionGuardian } from "./guardian.js";
import { asegurarAvisoDeStock } from "./stockCorto.js";
import { sinPrecioViejoDeLaCotizacion } from "./precioViejo.js";
import { insistirConLoQueFalta, sinPreguntaPendienteConsecutiva } from "./insistirCierre.js";
import { createBotAlert } from "./followUps.js";
import { notifyAdvisor } from "./advisorNotifications.js";
import { composeBlocks, MAX_BLOCKS, textoDeLaPieza } from "./quoteMessages.js";
import { sinCuestionarLaMedidaDada, sinPreguntasProhibidas } from "../domain/preguntasProhibidas.js";
import { medidasDelMensaje, medidasEscritasPorElCliente } from "../domain/medidaDelCliente.js";
import { mensajesDeLaVisitaActual } from "../domain/medidaPedida.js";
import { medidaEnDisputaDelPedido } from "./medidasDelPedido.js";
import {
  afirmaQueAceptanAceiteDelCliente,
  preguntaSiPuedeLlevarSuAceite,
  RESPUESTA_SEGURA_SOBRE_ACEITE,
} from "../domain/alcanceComercial.js";
import { sinJsonCrudo } from "../domain/jsonCrudo.js";
import { sinTrastienda } from "../domain/sinTrastienda.js";
import { conLocalesReales } from "./localesReales.js";
import { sql } from "../db/client.js";
import { formaDePagoSinDefinir, marcaQueNombro, pideFotos } from "../domain/preguntaDirecta.js";
import { conElEnvioExplicado, respuestaDeUbicacionFueraDeCobertura, respuestaFijaFueraDeCobertura, sinPreguntaDeLocalConUnoSolo, sinVisitaNiMapas } from "../domain/visitaImposible.js";
import { localesQueLeQuedanLejos, sinElLocalLejano } from "../domain/localLejano.js";
import {
  BENEFICIO_DE_REDES,
  esFraseDeBeneficios,
  nombraElBeneficioDeRedes,
  preguntaPorBeneficios,
  preguntaPorLaPromocion,
} from "../domain/beneficioDeRedes.js";
import {
  nombraUnServicioDeLaPromo,
  resumenDeLaPromocion,
  sinAsentimientoSuelto,
  yaSalioElResumenDeLaPromocion,
} from "./hechosDeTemporada.js";
import { sinFrasesDelTema } from "../domain/respuestaDelTema.js";
import { sinFraseColgando } from "../domain/fraseColgando.js";
import { soloQuitaOReordena } from "../domain/soloQuita.js";
import { esFraseDelDescuento, hablaDelDescuento, preguntaElPrecioPorLlanta, respuestaDelDescuento, seExplicaComo4x3 } from "../domain/ahorro.js";
import { ahorroVigente } from "./ahorroVigente.js";
import { pideQueSeLaRepitan, sinPreciosYaListados } from "../domain/preciosYaListados.js";
import { listaDeLaPieza } from "../domain/listaDeOpciones.js";
import { DESCUENTO_LO_CONFIRMA_EL_ASESOR, hayDescuentoEnEfectivo, hayPrecioIgualConCualquierPago, sinDescuentoAfirmado, hayPoliticaDePagos, preguntaPorDescuentoEnEfectivo, sinFrasesDeDescuentoSinDato, mencionaDescuentoEnEfectivo, politicaDePagos, preguntaPorElPago, niegaDescuentoEnEfectivo, respondeElPagoCompleto, sinDescuentoNegado, sinPagoSinRespuesta } from "../domain/datosDelNegocio.js";
import { sinNumerosDeCotizacion } from "../domain/numerosDeCotizacion.js";
import { precioDeLaOpcionGuardada, precioDelProducto, promocionVigente, type SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { sinPrecioPorLlantaConPromo } from "../domain/sinPrecioPorLlantaConPromo.js";
import { lineasConPromoDelCiclo, respaldoDelCatalogo } from "./lineasConPromo.js";
import { politica } from "../negocio/politica.js";
import { negocio } from "../negocio/index.js";
import { conPreguntaEnSuPropioMensaje } from "../domain/preguntaSola.js";
import { despedidaQueCorresponde } from "../domain/cierrePerdido.js";
import { motivoDeUbicacion, ofrecioLaUbicacion } from "../domain/ubicacionPedida.js";
import { pideOtroDia } from "./rutaOtroDia.js";
import { buildStoreLinksBlock, buildVisitPlanQuestion, preguntaHoyOCita, ubicacionDelLocalUnico } from "./quoteMessages.js";
import { preguntamosElDia } from "../domain/customerCommitment.js";
import { conLaPreguntaDelDia } from "../domain/preguntaDelDia.js";
import { buildStoreLinksBlockOnce } from "./storeLinks.js";
import { business } from "../config.js";
import { productosDelCatalogoMencionados } from "./catalog.js";
import { frenarHechosNuevosDelGuardian, podarHechosNuevosDelGuardian } from "../domain/guardianNoVendeSolo.js";
import { sinBloquesCalcados } from "../domain/calcoReciente.js";
import { conMapasCanonicos, quitarMenuDePreferencia, sinTelefonoPropio } from "../domain/candadosDeTexto.js";
import { MARCA_DE_LA_LISTA, MARCA_DE_LA_LISTA_QUE_INVITA, MARCA_DEL_MENU, respuestaDePreferencia } from "../domain/salesIntent.js";
import { sinPreguntaRepetidaEnElTurno } from "../domain/preguntaRepetidaEnElTurno.js";
import { estructurarTurno } from "../domain/estructuraDelTurno.js";
import {
  anunciaCotizacion, preguntaDeEquivalente, productoDeConsentimiento, sinCotizacionPrometida,
  preguntaLegitimaTrasCotizacionBloqueada,
  preguntaCualTrasMenuSinElegir,
  type MetadataDePieza,
} from "../domain/equivalentePendiente.js";
import { catalogoConPreciosPorPago, findByCode } from "./catalog.js";
import { esLaMismaMarca } from "../domain/marcaPedida.js";
import { preciosPorPagoDeLaConversacion } from "./preciosPorPago.js";
import { preguntaPorPrecioSegunPago } from "../domain/preciosPorPago.js";
import { afirmaUnaPromocion, esObjecionDePrecio, preguntaAlgoMasQueElPrecio, preguntaPorDescuentoOPromocion } from "../domain/objecionDePrecio.js";
import { masBaratasParaLaObjecion, respuestaAObjecionDeLaConversacion } from "./objecionDePrecio.js";
import { contextoDeEquivalencias } from "./medidasDelPedido.js";
import { sinEquivalenciasFalsas } from "../domain/equivalenciaEnTexto.js";
import { equivalentesDevueltos } from "../domain/equivalentesPorMostrar.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";
import { LINEA_ASESOR_REVISANDO, lineaDeMarcaPedida, pedidoSinStockDelResultado, pideElPrecio, sinFraseInventadaDelSinStock, sinMarcaEnEspera, sinNoHay } from "../domain/sinNoHay.js";
import { avisarPedidoSinStock, codigosMostrados } from "./sinStockAlAsesor.js";
import { conTodasSusMedidas } from "./variasMedidas.js";
import { loQuePreguntaElCliente } from "./loQuePreguntaElCliente.js";
import { conLasMedidasDelVehiculo } from "../domain/medidasDelVehiculo.js";
import { sinInventarUsadas } from "../domain/llantasChinas.js";
import { avisarLlantaDePedido } from "./llantaDePedidoAlAsesor.js";

/**
 * De qué puerta viene el texto.
 *
 * - `respuesta`: el turno normal (`index.ts`). El 90 % del tráfico.
 * - `retomada`: el bot contestando un mensaje que quedó huérfano mientras
 *   atendía un humano (`resumeBot.ts`). Es una respuesta real a un cliente
 *   real, escrita por el mismo agente: le tocan los mismos candados.
 * - `seguimiento`: el mensaje automático tras el silencio del cliente
 *   (`followUpProcessor.ts`).
 * - `plantilla`: la plantilla aprobada fuera de ventana. **No se le aplica
 *   nada**, y está en esta lista justamente para decirlo: su texto lo fija
 *   Meta, no se puede tocar, y pagar una revisión sería tirar el dinero.
 */
export type TipoDeSalida = "respuesta" | "retomada" | "seguimiento" | "plantilla";

/** Hallazgos del guardián que dicen «el borrador afirma algo falso»: con uno de estos, el borrador no se restaura. */
const CATEGORIAS_DE_DATO = new Set([
  "medida_incorrecta", "hecho_comercial_inventado", "precio_incorrecto",
  "stock_prometido", "tipo_negado_con_stock", "cotizacion_sin_medida",
]);

export interface ContextoDeSalida {
  /** `phone` decide el grupo del canary de modelos (agent/canary.ts) para el Guardián. */
  conversation: { id: number; current_cycle: number; stage: Stage; phone?: string | null };
  tipo: TipoDeSalida;
  /** Fase real de este turno; no necesariamente coincide con el máximo guardado en el Kanban. */
  faseOperativa?: Stage;
  /** Las herramientas que llamó el agente en este turno, para el Ángel Guardián. */
  huella?: readonly HuellaHerramienta[];
  /**
   * Lo que el cliente acaba de escribir en ESTE turno.
   *
   * La cadena leía solo la base, y por eso el 27-ago (conv 4732) le insistió
   * con el descuento a alguien que acababa de decir «ya compré en otro lugar»:
   * en la base seguía faltando la fecha de visita, y eso era todo lo que
   * `insistirConLoQueFalta` miraba. El clasificador que cierra como perdida
   * corre DESPUÉS de enviar, así que la etapa todavía decía `seguimiento_venta`.
   * El único sitio donde ese «ya compré» existe a tiempo es el mensaje mismo.
   */
  textoDelCliente?: string | null;
  /** Estado interno de la cadena: el texto que recibió el Ángel Guardián. */
  textoAntesDelGuardian?: string;
  /** Lo que el Ángel Guardián encontró en ese texto (para los candados que vienen después). */
  hallazgosDelGuardian?: RevisionGuardian["hallazgos"];
  /** Un cierre definitivo: ningún paso posterior puede anexar nada. */
  salidaTerminal?: boolean;
  /**
   * Por qué la cadena decidió NO enviar (solo seguimientos): el guardián vio
   * que insistía tras un rechazo, o el texto era calco de algo ya enviado.
   * Lo lee `followUpProcessor` para cancelar el job con ese motivo.
   */
  motivoDeSupresion?: "insiste_tras_rechazo" | "calco_del_hilo" | "el_cliente_avisa" | "cliente_fuera_de_cobertura" | "compra_a_distancia"
    | "guardian_rechazo_sin_salida" | "lista_ya_enviada" | "seguimiento_vacio";
  /**
   * El job de seguimiento que se está preparando. Va en la clave de las alertas
   * del candado `guardian_no_vende_solo`: dos seguimientos del mismo ciclo que
   * se bloquean con el mismo motivo son DOS bloqueos, no uno (39282).
   */
  jobId?: number;
  /**
   * Cuándo empezó este turno (antes de que corrieran el agente y sus
   * herramientas). Lo usa `sin_aviso_inventado`: «ya avisé al asesor» solo
   * puede salir si DESDE AQUÍ se registró una alerta o un aviso de verdad.
   */
  inicioDelTurno?: Date;
  /** Este turno termina sin empuje comercial, pero no cierra ni borra el ciclo. */
  suprimirEmpujeComercial?: boolean;
  /**
   * Un paso vació el turno y sabe que callar es lo correcto ESTA vez (no
   * siempre, que es `silencioEsCorrecto`): el cliente ya escribió de nuevo y
   * el turno siguiente le contesta. Ver `la_medida_del_cliente_no_se_cuestiona`.
   */
  callarEsteTurno?: boolean;
  /** La intención vigente es un servicio que no está en el catálogo de llantas. */
  consultaFueraDeCatalogo?: boolean;
  /**
   * Este turno ya contestó «¿tienen promociones?» con la promo de temporada:
   * el beneficio de redes no se pega detrás salvo que lo hayan nombrado.
   */
  promocionDeTemporadaRespondida?: boolean;
  /** «Ahora» de la cadena, para las pruebas de fechas (promo de temporada). Por defecto, el reloj. */
  ahora?: Date;
  /**
   * La oferta de cotizar que la puerta YA SABE que hizo (la equivalente, el
   * menú, «¿Cuál le cotizo…?»). Los pasos que reescriben la pregunta la
   * actualizan; quien guarda el saliente la usa para el hecho (`services/ofertaVigente.ts`).
   */
  ofertaDelTurno?: OfertaDeCotizar | null;
  /**
   * El candado de `generar_cotizacion` está puesto: la medida en juego la dedujo
   * el bot (`ctx.medidaSinConfirmar` del agente). El Guardián recibe el MISMO
   * hecho que el candado (simulador Competimotor 18-nov, CM26).
   */
  medidaSinConfirmar?: boolean;
  /** Sprint 2: este turno ya contestó con el bloque de precios por forma de pago (Competimotor). */
  preciosPorPagoRespondidos?: boolean;
  /** La pregunta del día que `el_dia_vuelve_tras_el_precio` agregó: `sin_calco_reciente` no la quita (F-06, 1790). */
  preguntaDelDiaQueVuelve?: string;
}

export interface PasoDeSalida {
  /** Cómo se llama en la lista y en las pruebas del orden. */
  nombre: string;
  /** En qué puertas corre. */
  corre: readonly TipoDeSalida[];
  /** Devuelve el texto ya tratado, o `null` para no enviar nada. */
  aplicar(texto: string, ctx: ContextoDeSalida): Promise<string | null>;
  /**
   * Declara que si este paso devuelve `null`, callar ES el resultado correcto
   * (el cliente se despidió, es un duplicado ya alertado). Sin esta marca, un
   * `null` en una puerta que contesta a un cliente se trata como turno perdido:
   * alerta al asesor y línea de respaldo. Ver `correrPasos`.
   */
  silencioEsCorrecto?: boolean;
}

/**
 * LA CADENA, EN ORDEN. Cambiar este array cambia lo que sale por las cuatro
 * puertas a la vez — que es exactamente el punto.
 */
export const PASOS: readonly PasoDeSalida[] = [
  {
    // EL CLIENTE DIJO QUE ÉL AVISA, O NO ES DE QUITO: EL RECORDATORIO NO SALE.
    //
    // Va primero y sin IA: no tiene sentido pagarle al guardián la revisión de
    // un mensaje que no debe existir. «Yo le aviso», «estaré en contacto»,
    // «ya le paso» (convs 20471, 20663, 12539, 19879, 20589) no cierran la
    // venta, pero el turno lo tomó el cliente. Y al que está fuera de Quito no
    // se le recuerda «¿a cuál local?» (conv 19031, Santo Domingo, 4 veces).
    // Ver domain/clientePosterga.ts y services/dondeEstaElCliente.ts.
    nombre: "el_cliente_tomo_el_turno",
    corre: ["seguimiento"],
    silencioEsCorrecto: true,
    async aplicar(texto, ctx) {
      const [ultimo] = await sql<{ content: string | null; direction: string }[]>`
        select content, direction from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and direction='inbound'
        order by created_at desc limit 1
      `;
      if (elClienteDijoQueAvisa(ultimo?.content)) {
        ctx.motivoDeSupresion = "el_cliente_avisa";
        console.log(`🤐 Conv ${ctx.conversation.id}: el cliente dijo que él avisa; el seguimiento no sale.`);
        return null;
      }
      // Tampoco a quien compra a distancia (conv 21766: «lo compro x este
      // medio… me envía», y al día siguiente «¿qué día puede pasar?»).
      const sinVisita = await porQueNoPasaPorElLocal(ctx.conversation.id, ctx.conversation.current_cycle, ultimo?.content);
      if (sinVisita && (preguntaElLocal(texto) || preguntaElDia(texto))) {
        ctx.motivoDeSupresion = sinVisita === "compra_a_distancia" ? "compra_a_distancia" : "cliente_fuera_de_cobertura";
        console.log(`🤐 Conv ${ctx.conversation.id}: ${sinVisita}; no se le recuerda el local ni el día.`);
        return null;
      }
      return texto;
    },
  },
  {
    // Un dato pendiente se vuelve spam si se pregunta en dos turnos seguidos.
    // Se limpia ANTES del guardián para que el revisor vea el borrador real que
    // queremos producir, no tenga que corregirlo y no dependa de IA para esto.
    nombre: "sin_pregunta_pendiente_consecutiva",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      return sinPreguntaPendienteConsecutiva(
        ctx.conversation.id, ctx.conversation.current_cycle, texto, ctx.textoDelCliente,
      );
    },
  },
  {
    // Guardián de salida (5-ago): determinístico, corre sobre TODO lo que el
    // bot va a decir. Bloquea pedir fotos, la disculpa repetida, el mensaje
    // calcado y el saludo a mitad de conversación — y alerta al asesor.
    // null = no enviar.
    nombre: "guardian_deterministico",
    corre: ["respuesta", "retomada"],
    // Su null es «bot atascado / mensaje duplicado / saludo repetido»: ya
    // alerta él mismo y repetir lo ya dicho sería peor que callar.
    silencioEsCorrecto: true,
    async aplicar(texto, ctx) {
      const vetted = await applyOutboundGuard(ctx.conversation.id, texto);
      return vetted.text;
    },
  },
  {
    // UNA PREGUNTA DIRECTA DE UBICACIÓN NUNCA TERMINA EN SILENCIO.
    //
    // Convs 22625 y 22481: el borrador aprobado era saludo + mapas + pregunta
    // de visita. El último paso quitó correctamente mapas/visita y no quedó
    // respuesta. Este respaldo se arma ANTES del Ángel Guardián para que el
    // revisor todavía lo vea; `sin_visita_si_no_puede_venir` sigue limitándose
    // a quitar al final de la cadena.
    nombre: "respuesta_de_ubicacion_fuera_de_cobertura",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!motivoDeUbicacion(ctx.textoDelCliente ?? "")) return texto;
      const estado = await dondeEstaElClienteSegunLoDicho(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente,
      );
      return estado === "fuera" ? respuestaDeUbicacionFueraDeCobertura(texto) : texto;
    },
  },
  {
    // LA FORMA DE PAGO QUE EL NEGOCIO NO DEFINIÓ LA CONFIRMA EL ASESOR, Y SE LE
    // AVISA (F-06, chat 697 «Si acepta cheques»). El texto no se toca: lo juzga
    // el Guardián con el hecho de `domain/preguntaDirecta.ts`; acá va el aviso,
    // para que «se lo confirma un asesor» no sea una promesa vacía. Solo Competimotor.
    nombre: "forma_de_pago_sin_definir_al_asesor",
    corre: ["respuesta"],
    async aplicar(texto, ctx) {
      const forma = formaDePagoSinDefinir(ctx.textoDelCliente);
      if (!politica.casosSueltosF06 || !forma) return texto;
      const ciclo = ctx.conversation.current_cycle;
      const dedupeKey = `${ctx.conversation.id}:${ciclo}:forma_de_pago_${forma}`;
      await createBotAlert({
        conversationId: ctx.conversation.id, cycle: ciclo, type: "caso_sin_resolver", priority: "medium",
        summary: `Pregunta si aceptan ${forma}`, exactReason: (ctx.textoDelCliente ?? "").slice(0, 300),
        suggestedAction: `Confirmarle al cliente si se acepta ${forma}: la política del negocio no lo define.`, dedupeKey,
      }).catch(() => undefined);
      await notifyAdvisor({
        conversationId: ctx.conversation.id, cycle: ciclo, eventType: "caso_sin_resolver", dedupeKey,
        title: `Pregunta si aceptan ${forma}`,
        reason: `Mensaje del cliente: “${(ctx.textoDelCliente ?? "").slice(0, 200)}”. El bot le dijo que se lo confirma un asesor.`,
        action: `Confirmarle si se acepta ${forma}.`,
      }).catch(() => undefined);
      console.log(`💳 Conv ${ctx.conversation.id}: preguntó por ${forma} (no definido): aviso al asesor.`);
      return texto;
    },
  },
  {
    // EL ENVÍO SE EXPLICA EN EL TURNO EN QUE DICE DE DÓNDE ES (Competimotor,
    // F-06: 1614 «Soy de manta», 1142 «Estoy. De quitto»). Antes del Guardián,
    // que tiene la frase en sus hechos. Ver domain/visitaImposible.ts.
    nombre: "envio_al_cliente_de_otra_ciudad",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const con = conElEnvioExplicado(texto, ctx.textoDelCliente);
      if (con !== texto) console.log(`🚚 Conv ${ctx.conversation.id}: el cliente dijo que está en otra ciudad; el turno explica el envío.`);
      return con;
    },
  },
  {
    // SI LA HERRAMIENTA BLOQUEÓ LA FIRMA, LA RECOMENDACIÓN CONSERVA UN PASO
    // SIGUIENTE LEGÍTIMO. Producción 22–24 sep: el modelo escribió «¿Le genero
    // la cotización por el juego de 4 llantas?» tras el error de la tool; el
    // guardián la quitó como pregunta_de_mas y siete clientes quedaron sin
    // pregunta final. Se transforma ANTES del guardián para que él revise ya
    // la forma válida, «¿Se la cotizo?», que OFRECIO_COTIZAR reconoce.
    nombre: "pregunta_legitima_tras_cotizacion_bloqueada",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const huella = ctx.huella ?? [];
      // Menú sin elegir (auditoría 19-oct, familia 2): la pregunta legítima
      // es «¿Cuál le cotizo…?». Se lee de la oferta que la puerta DECLARÓ, no de
      // la huella de la herramienta. Va también acá, antes del Guardián, para
      // que él revise ya la forma buena; el candado que la garantiza es
      // `menu_sin_elegir_pregunta_cual`, después de él.
      const menu = ctx.ofertaDelTurno;
      if (menu?.clase === "menu" && menu.sinElegir) {
        return preguntaCualTrasMenuSinElegir(texto, preguntaCualLeCotizo(menu.opciones ?? 3));
      }
      const bloqueo = huella.some(
        (paso) => paso.herramienta === "generar_cotizacion"
          && paso.resultado.includes("este turno no autorizó cotizar llantas"),
      );
      return bloqueo ? preguntaLegitimaTrasCotizacionBloqueada(texto) : texto;
    },
  },
  {
    // El Ángel Guardián (13-ago): revisión con IA de lo que se va a decir —
    // precios contra la cotización real, re-preguntas, contradicciones. Corre
    // DESPUÉS del guardián determinístico porque ese es gratis y este cuesta
    // tokens; se prende y apaga desde Ajustes. Falla abierto: si no contesta,
    // sale el borrador tal cual.
    nombre: "angel_guardian",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      // Una despedida de cierre determinista es una CONSTANTE: revisarla con
      // IA es pagar para que un modelo dude de un texto fijo. Medido 31-ago
      // (T115 nivel 2, guardián en mini): marcó insiste_tras_rechazo sobre la
      // propia despedida canónica en H05, H06 y H09.
      if (ctx.suprimirEmpujeComercial) return texto;
      ctx.textoAntesDelGuardian = texto;
      const revision = await revisarConGuardian(
        ctx.conversation, texto, ctx.huella ?? [],
        {
          tipo: ctx.tipo === "seguimiento" ? "seguimiento" : "respuesta",
          // Solo se consulta si el borrador dice que avisó: es un HECHO que el
          // revisor necesita para no inventar ni borrar esa frase.
          ...(afirmaQueAviso(texto)
            ? { avisoRegistrado: await avisoRegistradoEnElTurno(ctx.conversation.id, ctx.inicioDelTurno, ctx.huella ?? []) }
            : {}),
          ofertaDelTurno: ctx.ofertaDelTurno ?? null,
          ...(ctx.medidaSinConfirmar !== undefined ? { medidaSinConfirmar: ctx.medidaSinConfirmar } : {}),
        },
      );
      ctx.hallazgosDelGuardian = revision.hallazgos;
      // EL GUARDIÁN DE SEGUIMIENTO PUEDE CALLAR (auditoría 2-6 sep, familia A).
      //
      // Un seguimiento no contesta a nadie: si el guardián ve que insiste
      // después de que el cliente se despidió o pidió silencio, la respuesta
      // correcta no es reescribirlo, es no mandarlo. Hasta hoy solo podía
      // reescribir, y lo que salía era una copia de la despedida que ya se
      // había enviado: «Entendido. No le escribo más.» tres veces a quien dijo
      // «Callate» (conv 13411); «Gracias a usted 🤝» tres veces a quien dijo
      // «Disculpe no gracias..» (conv 13687). Un turno normal sigue igual: ahí
      // el cliente acaba de escribir y algo hay que contestarle.
      if (
        ctx.tipo === "seguimiento"
        && revision.hallazgos.some((h) => h.categoria === "insiste_tras_rechazo")
      ) {
        ctx.motivoDeSupresion = "insiste_tras_rechazo";
        return null;
      }
      return revision.texto;
    },
  },
  {
    // EL GUARDIÁN REVISA; NO VENDE POR SU CUENTA.
    //
    // 27-ago-2026, conv 11986: recibió un menú sin modelos ni precios y lo
    // convirtió en una vitrina nueva con FALKEN WILDPEAK M/T a $282.10.
    // Conv 11972: convirtió «no hay stock disponible» en una oferta de UNA
    // KENDA KR20 a $82.42. Pedírselo en la rúbrica ayuda, pero no garantiza:
    // por eso este paso determinístico corre INMEDIATAMENTE DESPUÉS de quien
    // reescribe y restaura el borrador si aparecen hechos comerciales nuevos.
    nombre: "guardian_no_vende_solo",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const borrador = ctx.textoAntesDelGuardian ?? texto;
      const productos = productosDelCatalogoMencionados(`${borrador}\n${texto}`);
      // Lo que el bot YA le dijo al cliente en este ciclo, piezas incluidas:
      // un producto o un precio que está ahí no es una oferta nueva, es la
      // misma. Sin esto el candado tiró 105 correcciones buenas en 4,6 días
      // (auditoría 2-6 sep). Ver domain/guardianNoVendeSolo.ts.
      // Y lo que las herramientas devolvieron ESTE turno como equivalentes de
      // verdad: nombrarlas no es vender solo (V3a, 28-sep: la reescritura que
      // nombraba la KR608 245/70R16 se podó y salió «¿Le muestro…?»).
      // Y los precios de las piezas del ciclo —la de este mismo turno incluida—
      // como HECHO (`preciosMostrados`), con sus totales del juego: por el
      // «· 4 = $771.88» de la KR605 que el cliente tenía en pantalla se tiró la
      // corrección del chat 27418 (familia 3, auditoría del 19-oct).
      const dicho = await loYaDichoEnElCiclo(ctx.conversation.id, ctx.conversation.current_cycle);
      // Bajo `tipo_negado_con_stock` / `stock_prometido`, la llanta del catálogo de
      // hoy de su medida, del tipo pedido y con stock para el juego es un HECHO que
      // el Guardián recibió: nombrarla con su precio no es vender solo (auditoría
      // 9-nov, 40017). Ver services/alternativaDelCatalogo.ts.
      const conAlternativa = (ctx.hallazgosDelGuardian ?? []).some((h) => CATEGORIAS_CON_ALTERNATIVA.has(h.categoria))
        || borradorNiegaElStock(borrador);
      const alternativa = conAlternativa && texto.trim() !== borrador.trim()
        ? await alternativaDelCatalogo(ctx.conversation.id, texto, productos, ctx.textoDelCliente)
          .catch((err) => { console.warn(`⚠️ alternativaDelCatalogo falló en la conv ${ctx.conversation.id}:`, err); return null; })
        : null;
      if (alternativa?.permitidas.length) {
        console.log(
          `🧭 Conv ${ctx.conversation.id}: la corrección nombra ${alternativa.permitidas.map((p) => `${p.brand} ${p.design}`).join(", ")} `
          + `(${alternativa.tiposPedidos.join("/") || "sin tipo pedido"}, ${alternativa.medida}, stock para el juego): cuenta como hecho del catálogo.`,
        );
      }
      const yaDicho = [dicho.texto, equivalentesDevueltos(ctx.huella ?? []), alternativa?.hecho].filter(Boolean).join("\n");
      const resultado = frenarHechosNuevosDelGuardian(borrador, texto, productos, yaDicho, dicho.preciosMostrados);
      // Sin poda no se valida nada: la corrección salió entera; solo se declara la oferta.
      if (!resultado.bloqueado) return alternativa ? await cerrarConLaAlternativa(texto, ctx, alternativa, false) : texto;

      // SI EL GUARDIÁN DIJO QUE EL BORRADOR ES UN DATO FALSO, NO SE RESTAURA.
      // Auditoría 25-27 sep (convs 23080, 23489, 23448): la corrección traía
      // una oferta nueva, este candado la tiró entera y salió el borrador con
      // la medida inventada («le entra la 215/60R17») o la llanta equivocada.
      // Se poda la oferta nueva y se manda lo que queda; solo si no queda nada
      // se cae al borrador, como antes.
      const datoFalso = (ctx.hallazgosDelGuardian ?? []).some((h) => CATEGORIAS_DE_DATO.has(h.categoria));
      const podado = datoFalso
        ? podarHechosNuevosDelGuardian(borrador, texto, productos, yaDicho, dicho.preciosMostrados)
        : null;
      if (podado) {
        console.warn(
          `✂️ Corrección del guardián podada en la conv ${ctx.conversation.id} (${resultado.motivos.join(", ")}): el borrador tenía un dato falso y no se restaura`,
        );
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "guardian_correccion_podada",
          priority: "medium",
          summary: "La corrección del guardián traía una oferta nueva y se mandó sin ella",
          exactReason:
            `El borrador tenía ${(ctx.hallazgosDelGuardian ?? []).map((h) => h.categoria).join(", ")} y la corrección agregaba ${resultado.motivos.join(", ")}. `
            + `Borrador: «${borrador.slice(0, 180)}». Enviado: «${podado.slice(0, 180)}».`,
          suggestedAction: "Revisa que lo enviado responda al cliente; el borrador original NO salió porque era un dato falso.",
          dedupeKey:
            `guardian_podada:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${resultado.motivos.join("-")}`,
        }).catch(() => undefined);
        return alternativa ? await cerrarConLaAlternativa(podado, ctx, alternativa, true) : podado;
      }
      // Podada no quedó nada y el borrador es el dato falso: con la alternativa
      // del catálogo a mano, sale el respaldo fijo en vez del borrador.
      if (datoFalso && alternativa) return await cerrarConLaAlternativa("", ctx, alternativa, true);

      // UN BORRADOR QUE EL GUARDIÁN MARCÓ COMO MALO NO SALE (39282, dos veces).
      // Un seguimiento no contesta a nadie: si el Guardián rotuló el borrador con
      // un hallazgo de severidad ALTA (contradicción, ignora la pregunta, la
      // re-pregunta…) y su corrección no puede salir porque este candado la
      // bloquea, restaurar el borrador es mandar justo lo que él acaba de
      // calificar de error. Se calla. Con hallazgos medios o bajos el borrador
      // sigue saliendo como antes: no vale la pena perder el recordatorio.
      const borradorRechazado = ctx.tipo === "seguimiento"
        && (ctx.hallazgosDelGuardian ?? []).some((h) => h.severidad === "alta");

      console.warn(
        `🛑 Corrección comercial frenada en la conv ${ctx.conversation.id}: ${resultado.motivos.join(", ")}${borradorRechazado ? " (el seguimiento se suprime: el borrador estaba marcado como error)" : ""}`,
      );
      // La clave incluye el job (o la hora si no hay job): cada bloqueo deja su
      // rastro. Con la clave por ciclo la 2.ª alerta del 39282 no se grabó
      // porque la 1.ª seguía abierta (`on conflict do nothing`).
      const cuando = ctx.jobId !== undefined ? `job${ctx.jobId}` : `h${Math.floor(Date.now() / 3_600_000)}`;
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "guardian_hecho_nuevo_bloqueado",
        priority: "high",
        summary: "El guardián intentó agregar una oferta que el borrador no traía",
        exactReason:
          `Se frenó la corrección por: ${resultado.motivos.join(", ")}. `
          + `Borrador: «${borrador.slice(0, 180)}». Corrección: «${texto.slice(0, 180)}».`,
        suggestedAction: borradorRechazado
          ? "El seguimiento NO se envió: el guardián había marcado el borrador como error y su corrección no podía salir. Revisa si el cliente necesita un mensaje a mano."
          : "El cliente recibió el borrador original. Revisa por qué el guardián intentó vender con datos del catálogo.",
        dedupeKey:
          `guardian_hecho_nuevo:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${resultado.motivos.join("-")}:${cuando}`,
      }).catch(() => undefined);
      if (borradorRechazado) {
        ctx.motivoDeSupresion = "guardian_rechazo_sin_salida";
        return null;
      }
      return resultado.texto;
    },
  },
  {
    // EL AVISO DE «MEDIDAS DISTINTAS» SE QUEDA (auditoría 9-nov, sprint 5b).
    //
    // 39897 · «Que precio tienen en 175 x. Rin 16»: la lámina salió con tres
    // medidas del aro 16 y el aviso «⚠️ Ojo: estas opciones son de *medidas
    // distintas*…»; el Guardián mini lo borró entero (`cotizacion_sin_medida`)
    // y el cliente recibió la lista sin saber que cada llanta era de otra
    // medida. 39787: lo dejó, pero sin las medidas (`medida_incorrecta`).
    //
    // El aviso es verdad de la herramienta: si el borrador lo traía y la
    // corrección ya no trae su PRIMERA FRASE exacta, se repone esa frase —
    // en lugar de la versión cambiada, o arriba si la quitó—. La re-pregunta
    // de la medida no se repone: quitarla puede ser correcto (39845).
    // Va después de `guardian_no_vende_solo`, que puede restaurar el borrador.
    nombre: "aviso_de_medidas_se_queda",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const frase = fraseDelAvisoEn(ctx.textoAntesDelGuardian);
      if (!frase || texto.includes(frase)) return texto;
      const cambiada = texto.match(ORACION_DE_MEDIDAS_DISTINTAS)?.[0];
      const repuesto = cambiada
        ? texto.replace(cambiada, ` ${frase}`).replace(/^[ \t]+/gm, "")
        : composeBlocks(frase, texto);
      console.warn(`📏 Conv ${ctx.conversation.id}: la corrección ${cambiada ? "cambió" : "quitó"} el aviso de medidas distintas; se repuso.`);
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "aviso_de_medidas_repuesto",
        priority: "low",
        summary: "El Guardián quitó el aviso de «medidas distintas» de la lámina; se repuso",
        exactReason: `Borrador con el aviso: «${frase}». La corrección decía: «${texto.slice(0, 240)}».`,
        suggestedAction: "Nada que hacer: el cliente recibió el aviso. Sirve para medir cuánto lo borra el Guardián.",
        dedupeKey: `aviso_de_medidas_repuesto:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${Date.now()}`,
      }).catch(() => undefined);
      return repuesto;
    },
  },
  {
    // EL DEDUPE OTRA VEZ, PORQUE EL GUARDIÁN REESCRIBE DESPUÉS DE ÉL.
    //
    // 30-ago-2026, corrida T115 conv 9887 turnos 9-10: el primer
    // `sin_pregunta_pendiente_consecutiva` limpió el borrador, pero el Ángel
    // Guardián reescribió («el cliente no eligió local») y REINTRODUJO la
    // pregunta del local — dos turnos seguidos con la misma pregunta, que es
    // exactamente lo que el paso 1 existe para impedir. Todo lo que reescribe
    // tiene que volver a pasar por el dedupe; corre tras `guardian_no_vende_solo`
    // para ver el texto ya definitivo del guardián.
    nombre: "sin_pregunta_consecutiva_tras_guardian",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      return sinPreguntaPendienteConsecutiva(
        ctx.conversation.id, ctx.conversation.current_cycle, texto, ctx.textoDelCliente,
      );
    },
  },
  {
    // «EQUIVALENTE» SOLO LO QUE EQUIVALE (familia 1-B, auditoría 22-24 sep).
    //
    // La palabra salió por cinco puertas pegada a medidas que no montaban o
    // que iban al revés de lo pedido: la lámina (165/65R13 a quien pidió aro
    // 14, conv 22533), la regla de la cotización («le entra la 215/60R17» por
    // una 235/60R17, conv 23080 — y el freno del guardián restauró ese
    // borrador), la búsqueda («más ancha» → la misma sección, conv 22975) y el
    // modelo a mano («más alta cercana sería 235/65R16», +3,4 %, conv 23021;
    // «238 70 16» → 215/65R16 sin aclarar, conv 15644). Va después de todo lo
    // que reescribe, y el juez es uno solo: `domain/equivalencia.ts`.
    nombre: "sin_equivalencias_falsas",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const contexto = await contextoDeEquivalencias(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente,
      );
      const { texto: limpio, reemplazadas } = sinEquivalenciasFalsas(texto, contexto);
      if (!reemplazadas.length) return texto;
      const detalle = reemplazadas.map((r) => `${r.medida} (${r.motivo})`).join(", ");
      console.warn(`📏 Equivalencia falsa cambiada en la conv ${ctx.conversation.id}: ${detalle}`);
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "equivalencia_falsa",
        priority: "high",
        summary: "El bot iba a ofrecer como equivalente una medida que no lo es",
        exactReason: `Medidas: ${detalle}. Frase: «${reemplazadas[0].frase.slice(0, 200)}». Se cambió por una línea honesta.`,
        suggestedAction: "Confirmá con el cliente qué medida le calza: la línea que recibió ofrece que el asesor lo revise.",
        dedupeKey: `equivalencia_falsa:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${reemplazadas[0].medida}`,
      }).catch(() => undefined);
      return limpio;
    },
  },
  {
    // El stock, después del que reescribe. El seguimiento también afirma la
    // cotización («su cotización de $262.60 sigue vigente») y sale días
    // después: si en ese rato el stock bajó, es el peor mensaje para prometer
    // un juego que no existe. Ver services/stockCorto.ts.
    nombre: "aviso_de_stock",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const conStock = await asegurarAvisoDeStock(
        ctx.conversation.id, ctx.conversation.current_cycle, texto,
      );
      return conStock.texto;
    },
  },
  {
    // EL ENVÍO, OTRA VEZ DESPUÉS DEL GUARDIÁN (F-06, simulador 27-nov: a «Soy de
    // manta» y «Soy de GYE» el Guardián dejó «Perfecto, gracias.» / «Sí, es en
    // Santo Domingo.»). Mismo dueño que `envio_al_cliente_de_otra_ciudad`; si el
    // texto ya habla del envío, no toca nada.
    nombre: "envio_al_cliente_de_otra_ciudad_tras_guardian",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const con = conElEnvioExplicado(texto, ctx.textoDelCliente);
      if (con !== texto) console.log(`🚚 Conv ${ctx.conversation.id}: el Guardián quitó el envío; se repone.`);
      return con;
    },
  },
  {
    // LA FOTO SE CONTESTA (F-06 / N2, 1456 y 538): si el cliente pidió foto y el
    // texto final no la menciona (el Guardián o el atajo dejaron solo la
    // pregunta del menú), va una línea al frente. La lámina ya es la foto: no
    // se reenvía (`preparar_opciones`). Solo Competimotor, después del Guardián.
    nombre: "la_foto_se_contesta",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!politica.casosSueltosF06 || !pideFotos(ctx.textoDelCliente)) return texto;
      if (/\bfotos?\b|\bimagen\b|\bl[aá]mina\b/i.test(texto)) return texto;
      console.log(`📷 Conv ${ctx.conversation.id}: pidió foto y el texto no la contestaba; se agrega la línea.`);
      return `La imagen que le mandé arriba es la foto de las llantas 👆 Si desea fotos reales, un asesor se las puede compartir por aquí.\n---\n${texto}`;
    },
  },
  {
    // LA MARCA QUE PIDIÓ SE NOMBRA (F-06, chat 884: «Maxiis 195/50/15» → la lámina
    // con otras marcas sin decir nada de Maxxis). Si la lámina de ESTE turno no
    // trae la marca que nombró y el texto tampoco la nombra, va una línea al
    // frente, sin «no hay» (Competimotor). Después del Guardián, que la quitaba.
    nombre: "la_marca_pedida_se_nombra",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!politica.casosSueltosF06) return texto;
      const marca = marcaQueNombro(ctx.textoDelCliente);
      if (!marca) return texto;
      // Los códigos de la lámina de ESTE turno: de la huella (agente) o, si el
      // turno fue por una ruta directa sin huella, de la pieza guardada (hecho).
      let codigos = codigosMostrados(ctx.huella ?? []);
      if (!codigos.length) {
        const [pieza] = await sql<{ codes: unknown }[]>`
          select metadata->'codes' as codes from messages
          where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
            and metadata->>'piece'='options'
            and created_at > coalesce((select max(created_at) from messages where conversation_id=${ctx.conversation.id} and direction='inbound'), 'epoch')
          order by created_at desc, id desc limit 1
        `;
        codigos = Array.isArray(pieza?.codes) ? pieza.codes.map(String) : [];
      }
      const lamina = codigos.map((c) => findByCode(c)).filter((p): p is NonNullable<typeof p> => Boolean(p));
      if (!lamina.length || lamina.some((p) => esLaMismaMarca(p.brand, marca))) return texto;
      const nombre = marca.toUpperCase();
      // El aviso al asesor sale siempre: por si el cliente quiere solo esa marca
      // (y para que `sin_aviso_inventado` no cambie la frase).
      const ciclo = ctx.conversation.current_cycle;
      const dedupeKey = `${ctx.conversation.id}:${ciclo}:marca_pedida_${marca}`;
      const medida = lamina[0]?.sizeLabel ?? "";
      await createBotAlert({
        conversationId: ctx.conversation.id, cycle: ciclo, type: "caso_sin_resolver", priority: "medium",
        summary: `Pidió ${nombre}${medida ? ` en ${medida}` : ""}`, exactReason: (ctx.textoDelCliente ?? "").slice(0, 300),
        suggestedAction: `Revisar si se consigue ${nombre}${medida ? ` ${medida}` : ""} y escribirle al cliente.`, dedupeKey,
      }).catch(() => undefined);
      await notifyAdvisor({
        conversationId: ctx.conversation.id, cycle: ciclo, eventType: "caso_sin_resolver", dedupeKey,
        title: `Pidió ${nombre}${medida ? ` en ${medida}` : ""}`,
        reason: `La lámina salió con otras marcas (${[...new Set(lamina.map((p) => p.brand))].join(", ")}).`,
        action: `Revisar si se consigue ${nombre} y escribirle al cliente.`,
      }).catch(() => undefined);
      console.log(`🏷️ Conv ${ctx.conversation.id}: pidió ${nombre} y la lámina no la trae; se nombra y se avisa al asesor.`);
      const yaLaNombra = new RegExp(`\\b${marca.replace(/(.)\1/g, "$1+")}`, "i").test(texto.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      // 22-dic-2026: con otras marcas en la lámina la venta no espera al asesor.
      const sinEspera = politica.nuncaDecirNoHay ? sinMarcaEnEspera(texto, nombre, medida) : texto;
      if (yaLaNombra || sinEspera !== texto) return sinEspera;
      return `${politica.nuncaDecirNoHay
        ? lineaDeMarcaPedida(nombre, medida)
        : `La *${nombre}* en esa medida se la revisa un asesor; mientras tanto, estas son las que tengo 👇`}\n---\n${texto}`;
    },
  },
  {
    // EN COMPETIMOTOR NO EXISTE «NO HAY» (Carlos y Jenny, 21-nov-2026; conv 469:
    // «no me aparece stock disponible… no puedo darle precio real»). Después
    // del Guardián, que es el último que reescribe: lo que se le escapó al
    // vendedor y al revisor se cambia por «Claro… le recomiendo estas
    // opciones» (24-nov: ya no se nombra el stock; si preguntó el precio, «ya
    // le estoy revisando el valor promocional…»), y el vendedor recibe el
    // aviso con lo pedido y lo mostrado.
    // Sin `politica.nuncaDecirNoHay` (Depot) no hace nada. Ver domain/sinNoHay.ts.
    nombre: "sin_no_hay",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      if (!politica.nuncaDecirNoHay) return texto;
      const huella = ctx.huella ?? [];
      const hayOpciones = codigosMostrados(huella).length > 0;
      const pidePrecio = ctx.tipo !== "seguimiento" && pideElPrecio(ctx.textoDelCliente);
      if (ctx.tipo !== "seguimiento") {
        // Lo que el Guardián agregó sin «no hay» en el borrador ni en la búsqueda se va
        // antes del aviso: si no, la frase inventada dispara «Pidió algo sin stock».
        texto = sinFraseInventadaDelSinStock(texto, {
          borrador: ctx.textoAntesDelGuardian ?? texto,
          huboSinStock: huella.some((h) => pedidoSinStockDelResultado(h.resultado) !== null),
        });
        const aviso = await avisarPedidoSinStock({
          conversation: ctx.conversation,
          huella,
          textoDelCliente: ctx.textoDelCliente,
          borrador: [ctx.textoAntesDelGuardian, texto].filter(Boolean).join("\n"),
        });
        const limpio = sinNoHay(texto, { hayOpciones, pidePrecio });
        // Sin ninguna parecida, el cliente se queda con quién se la busca.
        if (aviso.avisado && !hayOpciones && !/\basesor\b/i.test(limpio)) {
          return `${limpio}\n---\n${LINEA_ASESOR_REVISANDO}`;
        }
        return limpio;
      }
      return sinNoHay(texto, { hayOpciones });
    },
  },
  {
    // LA LISTA DE PEDIDO (Competimotor/Mundillantas, 4-dic-2026): si el turno
    // mostró o cotizó una llanta que no está en Fénix sino en la lista de las
    // que se consiguen el mismo día, el asesor se entera para conseguirla. El
    // texto al cliente no cambia: se le habla como si estuviera en stock.
    // Sin `politica.listaDePedido` (Depot) no hace nada.
    nombre: "llanta_de_pedido",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!politica.listaDePedido) return texto;
      await avisarLlantaDePedido({
        conversation: ctx.conversation,
        huella: ctx.huella ?? [],
        textoDelCliente: ctx.textoDelCliente,
        textoDelBot: texto,
      }).catch((e: unknown) => {
        console.error(`⚠️ Conv ${ctx.conversation.id}: no salió el aviso de llanta de pedido:`, e instanceof Error ? e.message : e);
      });
      return texto;
    },
  },
  {
    // La política de servicios ajenos al catálogo no puede depender de que el
    // revisor la vea. Si el cliente pregunta por usar su propio aceite, una
    // afirmación del modelo compromete al taller; se reemplaza por lo único
    // respaldado: confirmación directa de un asesor.
    nombre: "alcance_fuera_de_catalogo",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (
        !ctx.consultaFueraDeCatalogo
        || !preguntaSiPuedeLlevarSuAceite(ctx.textoDelCliente ?? "")
        || !afirmaQueAceptanAceiteDelCliente(texto)
      ) return texto;
      return RESPUESTA_SEGURA_SOBRE_ACEITE;
    },
  },
  {
    // LA DESPEDIDA, CUANDO LA VENTA SE PERDIÓ DE VERDAD.
    //
    // Va antes de `insistir_con_lo_que_falta` porque es exactamente ese paso el
    // que hay que callar: el 27-ago (conv 4732) el cliente escribió «Gracias ya
    // compré en otro lugar», el modelo contestó bien —«Entendido, gracias por
    // avisar»— y el candado del cierre le pegó detrás «¿Qué día cree que puede
    // pasar… con 25 % de descuento, $73.92 menos». Nadie escribió ese mensaje:
    // lo pegó una regla que lee la base y no al cliente.
    //
    // Y va DESPUÉS del Ángel Guardián por la razón de siempre: el guardián
    // reescribe, y lo que tiene que ser cierto sí o sí va al final. Reemplaza
    // el texto entero: cuando alguien acaba de decir que compró en otro lado,
    // lo único que corresponde es despedirse bien. Ver `domain/cierrePerdido.ts`.
    nombre: "despedida_de_venta_perdida",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const despedida = despedidaQueCorresponde(ctx.textoDelCliente ?? "");
      if (!despedida) return texto;
      // Conv 11818, 27-ago-2026: después de «ya hice el pedido aquí en Ibarra»
      // la despedida recibió los mapas de Depot porque ubicación corre después.
      // Marcarla terminal protege también de cualquier paso que se agregue en
      // el futuro: después de una compra ajena no hay otro mensaje comercial.
      ctx.salidaTerminal = true;
      if (texto.trim() === despedida) return texto;
      console.log(
        `👋 Venta perdida en la conv ${ctx.conversation.id}: se reemplazó el cierre por la despedida`,
      );
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "venta_perdida_despedida",
        priority: "medium",
        summary: "El cliente dijo que ya no sigue: el bot se despidió y dejó de insistir",
        exactReason:
          `El cliente escribió: «${(ctx.textoDelCliente ?? "").slice(0, 160)}». `
          + `El borrador que iba a salir era: «${texto.slice(0, 200)}».`,
        suggestedAction:
          "El bot ya no le insiste. Si te consta que la venta sigue viva, retomala vos desde el panel.",
        dedupeKey: `venta_perdida_despedida:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
      }).catch(() => undefined);
      return despedida;
    },
  },
  {
    // EL MAPA NO ESPERA SU TURNO EN EL EMBUDO.
    //
    // Manuel, 27-ago: «si preguntan dónde estamos, o si son de una provincia,
    // que solo mande los links de las ubicaciones para que vean rápido —
    // no siempre la conversación va en el orden que queremos». Conv 11901: el
    // cliente preguntó «De donde son», el bot contestó «Son *Kenda*»; después
    // dijo «Soy de provincia de santo domingo» y el bot habló de Cumbayá y
    // Quito Sur SIN UN SOLO LINK, y tuvo que entrar el asesor a mano.
    //
    // Va después del Ángel Guardián por lo de siempre —él reescribe— y antes
    // del cierre, para que la pregunta del día quede al final del turno.
    // Ver `domain/ubicacionPedida.ts`.
    nombre: "ubicacion_cuando_la_piden",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      let motivo = motivoDeUbicacion(ctx.textoDelCliente ?? "");
      // El bot los ofreció y el cliente contestó con un acuse: es un sí, y lo
      // ofrecido se entrega (conv 19879, 16-sep). Si el mensaje anterior ya
      // traía los links, el «Ok» es solo un acuse.
      if (!motivo && esAcuseSimple(ctx.textoDelCliente ?? "")) {
        const anterior = await lastOutboundText(ctx.conversation.id);
        const yaLosMandamos = business.stores.some(
          (store) => store.mapsUrl && (anterior ?? "").includes(store.mapsUrl),
        );
        if (!yaLosMandamos && ofrecioLaUbicacion(anterior)) motivo = "la_pidio";
      }
      if (!motivo) return texto;
      // Si el turno YA lleva los mapas (la cotización los manda), no se duplican.
      const yaLosLleva = business.stores.some(
        (store) => store.mapsUrl && texto.includes(store.mapsUrl),
      );
      if (yaLosLleva) return texto;
      // Preguntó: el mapa sale aunque ya se lo hayamos mandado — si vuelve a
      // preguntar es porque no lo encontró. Solo nombró su ciudad: sale una vez.
      const mapas = motivo === "la_pidio"
        ? buildStoreLinksBlock()
        : await buildStoreLinksBlockOnce(ctx.conversation.id);
      if (!mapas) return texto;
      console.log(
        `📍 Ubicación pegada en la conv ${ctx.conversation.id} (${motivo})`,
      );
      if (!hayQueElegirLocal) {
        return await conElLocalUnico(texto, mapas, ctx.conversation.id,
          politica.casosSueltosF06 && motivo === "la_pidio" ? { primero: true, textoDelCliente: ctx.textoDelCliente } : {});
      }
      return `${texto}\n---\n${mapas}`;
    },
  },
  {
    // Y la pregunta que falta, si el turno se fue por otro lado. Manuel,
    // 27-ago: «si hago preguntas se desvía la conversación y no acaba con una
    // pregunta». Ver domain/preguntaPendiente.ts. Fuera del seguimiento: ese
    // tiene su propio libreto y su propio cierre.
    nombre: "insistir_con_lo_que_falta",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (ctx.suprimirEmpujeComercial) return texto;
      // Sprint 4 (Competimotor, 1011): a quien acaba de pedir tiempo («la
      // próxima semana… me quedé sin fondos») no se le pega «¿Qué día cree que
      // puede ir?». Sin la política (Depot), igual que antes.
      if (politica.seguimientos?.respetarPlazoDelCliente && pidioTiempo(ctx.textoDelCliente)) return texto;
      // El cliente todavía no eligió del menú: la pregunta del turno es «¿Cuál
      // le cotizo…?» y el local no corresponde (auditoría 19-oct, familia 2).
      if (esPreguntaCualLeCotizo(texto)) return texto;
      // Lo mismo si el turno cierra OFRECIENDO COTIZAR —el menú («¿Le cotizo la
      // 1, la 2 o la 3?») o una llanta («¿Le cotizo la Kenda KR608?»)—: la
      // pregunta del turno es esa, y el local va después de cotizar (auditoría
      // 9-nov, 39887: a un segundo de la oferta, «¿A cuál local…?»).
      if (ofertaEnElTexto(texto, [], ctx.ofertaDelTurno)) return texto;
      const insistido = await insistirConLoQueFalta(
        ctx.conversation.id, ctx.conversation.current_cycle, texto, ctx.textoDelCliente,
        ctx.faseOperativa,
      );
      if (insistido.agregado) {
        console.log(
          `📌 Turno cerrado sin pedir ${insistido.agregado} en la conv ${ctx.conversation.id}: se agregó la pregunta`,
        );
      }
      return insistido.texto;
    },
  },
  {
    // «YA AVISÉ AL ASESOR» SOLO SI QUEDÓ REGISTRADO — Y «SE LO CONSULTO» SE
    // CUMPLE. Un solo dueño para la promesa de escalar (familia 2-E, 28-sep).
    //
    // Antes esto era `lo_prometido_se_ejecuta` (T115 E01, 31-ago: el mini
    // escribió «ya le avisé» sin avisar): si el texto afirmaba un aviso y no
    // había NINGUNO en el ciclo, lo mandaba. Dos grietas: miraba el ciclo, no
    // el turno —en la conv 21766 los avisos del ciclo existían y habían
    // rebotado todos con 131047, así que «ya está avisado el asesor» pasó como
    // cierto—, y dejaba al cliente leyendo un pasado («ya avisé») que el
    // sistema acababa de inventar.
    //
    // Ahora: una afirmación de aviso SIN registro en este turno se reescribe
    // como «Se lo consulto y le confirmo.», y esa consulta —o la que el
    // guardián o el anti-bucle escriban con esas palabras— se registra de
    // verdad: alerta alta y aviso al asesor. Va DESPUÉS del Ángel Guardián,
    // que también escribe la frase, y antes de separar la pregunta porque
    // cambia una oración. Ver domain/avisoAlAsesor.ts y services/avisoAlAsesor.ts.
    nombre: "sin_aviso_inventado",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const afirma = afirmaQueAviso(texto);
      if (!afirma && !prometeConsultar(texto)) return texto;
      if (await avisoRegistradoEnElTurno(ctx.conversation.id, ctx.inicioDelTurno, ctx.huella ?? [])) return texto;
      const honesto = afirma ? sinAvisoInventado(texto).texto : texto;
      if (afirma) {
        console.warn(`✂️ Conv ${ctx.conversation.id}: el texto decía que avisó al asesor sin registro; se reescribió.`);
      }
      await registrarConsultaPrometida(ctx.conversation, ctx.textoDelCliente ?? null, honesto)
        .catch((err) => console.warn(`⚠️ sin_aviso_inventado no pudo registrar la consulta en la conv ${ctx.conversation.id}:`, err));
      return honesto;
    },
  },
  {
    // Las preguntas de más, también al final y por la misma razón que el stock
    // y los números: quien las escribe es el Ángel Guardián, que corre DESPUÉS
    // de todos los candados deterministas. Y con esta familia no alcanza con
    // pedírselo: puesto a revisar «¿Cuántas llantas necesita?» la marcó en ALTA
    // y su propia corrección terminó con «¿Cuántas llantas desea llevar?»
    // (simulador, 26-ago). Ver domain/preguntasProhibidas.ts.
    nombre: "sin_preguntas_prohibidas",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const depurado = sinPreguntasProhibidas(texto);
      if (depurado.quitadas.length) {
        console.warn(
          `✂️ Pregunta de más quitada en la conv ${ctx.conversation.id}: ${depurado.quitadas.join(" | ")}`,
        );
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "pregunta_de_mas",
          priority: "medium",
          summary: "Se quitó una pregunta que le costaba un turno a la venta",
          exactReason: `El bot iba a preguntar: «${depurado.quitadas.join(" | ")}». Se quitó antes de enviarla.`,
          suggestedAction: "El cliente NO la recibió. Delata que el modelo o el guardián se saltaron el contrato de cierre.",
          dedupeKey: `${ctx.conversation.id}:${ctx.conversation.current_cycle}:pregunta_de_mas:${depurado.quitadas[0].slice(0, 60)}`,
        }).catch(() => undefined);
      }
      return depurado.texto;
    },
  },
  {
    // LA MEDIDA QUE EL CLIENTE ESCRIBIÓ NO SE CUESTIONA NI SE VUELVE A PEDIR
    // (familia 2-H, 28-sep). Conv 12625: con 195/55R16 escrita dos veces, el
    // Ángel Guardián escribió «usted llegó por llanta de camioneta y esa medida
    // es de auto… envíeme una foto» y los seguimientos lo copiaron cuatro
    // veces. Va después del guardián porque es él quien lo escribía; con dos
    // medidas en disputa (conv 22629) no corre: ahí preguntar es lo correcto.
    // Ver domain/medidaDelCliente.ts y domain/preguntasProhibidas.ts.
    nombre: "la_medida_del_cliente_no_se_cuestiona",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      // «Escribió su medida» se le pregunta al HECHO de cada entrante
      // (`medida_escrita`, familia 3): el mismo que leen el agente y la ficha.
      const entrantes = await sql<{ content: string; metadata: unknown; created_at: Date }[]>`
        select content, metadata, created_at from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and direction='inbound' ${soloLoDelTurno()}
        order by created_at desc limit 20
      `;
      const medidas = [...new Set([
        ...mensajesDeLaVisitaActual(entrantes).flatMap((m) => medidasDelMensaje(m)),
        ...medidasEscritasPorElCliente([ctx.textoDelCliente]),
      ])];
      if (!medidas.length) return texto;
      const depurado = sinCuestionarLaMedidaDada(texto, medidas);
      if (!depurado.quitadas.length) return texto;
      if (await medidaEnDisputaDelPedido(ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente)) {
        return texto;
      }
      console.warn(
        `✂️ Conv ${ctx.conversation.id}: se quitó lo que cuestionaba su medida ${medidas.join(", ")}: ${depurado.quitadas.join(" | ")}`,
      );
      if (depurado.texto.trim() || (ctx.tipo !== "respuesta" && ctx.tipo !== "retomada")) return depurado.texto;
      // SI NO QUEDA NADA, SALE LO QUE DICE LA LÁMINA (chat 29418): el cierre
      // era solo «necesito la medida exacta», y sin él el turno caía en «Le
      // consulto con un asesor» a quien acababa de recibir las opciones de su
      // medida. Lo que correspondía decir son esos precios.
      const [pieza] = await sql<{ metadata: Parameters<typeof textoDeLaPieza>[0] }[]>`
        select metadata from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and metadata->>'piece'='options'
        order by created_at desc limit 1
      `;
      // Solo si la lámina es de SU medida: la que salió por el vehículo antes de
      // que llegara la medida (chat 26561) no es lo que él pidió.
      const deSuMedida = typeof pieza?.metadata?.sizeLabel === "string" && medidas.includes(pieza.metadata.sizeLabel);
      const lista = deSuMedida ? textoDeLaPieza(pieza?.metadata ?? null) : null;
      if (lista) {
        console.warn(`📋 Conv ${ctx.conversation.id}: el turno quedaba vacío; sale la lista de la lámina.`);
        return lista;
      }
      // Y SI LA MEDIDA LLEGÓ MIENTRAS SE ARMABA ESTE TURNO (chat 26561): la
      // lámina salió por el vehículo, el cliente escribió «185/ 65/15» en el
      // medio y este paso le quitó la pregunta. El turno siguiente contesta
      // con su medida: aquí el respaldo «Le consulto con un asesor» sobra.
      if (ctx.inicioDelTurno) {
        const [nuevo] = await sql<{ id: number }[]>`
          select id from messages
          where conversation_id=${ctx.conversation.id} and direction='inbound'
            and created_at > ${ctx.inicioDelTurno}
          limit 1
        `;
        if (nuevo) {
          console.warn(`🤫 Conv ${ctx.conversation.id}: el cliente escribió su medida en el medio; contesta el turno siguiente.`);
          ctx.callarEsteTurno = true;
        }
      }
      return depurado.texto;
    },
  },
  {
    // LO QUE PREGUNTÓ Y EL SISTEMA SABE, LLEGA (pruebas del 23-dic-2026). Tres
    // datos que el modelo o el Guardián se saltaban: la cuenta del velocímetro y
    // la presión (salían llantas con precio y la pregunta sin contestar), las
    // medidas del carro que nombró («estas son las que más se usan», sin decir
    // cuáles) y «xinas», que se volvía «las de Facebook son usadas».
    // Ver services/loQuePreguntaElCliente.ts.
    nombre: "lo_que_pregunto_se_contesta",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!ctx.textoDelCliente || !texto.trim()) return texto;
      const lee = await loQuePreguntaElCliente(ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente)
        .catch((error) => { console.error("⚠️ No se pudo leer lo que preguntó:", error); return null; });
      if (!lee) return texto;
      let salida = texto;
      if (lee.chinasNuevas) {
        const { texto: sinUsadas, quitadas } = sinInventarUsadas(salida);
        if (quitadas.length) console.warn(`✂️ Conv ${ctx.conversation.id}: dijo chinas, no usadas; se quitó: ${quitadas.join(" | ")}`);
        salida = sinUsadas;
      }
      if (lee.vehiculo && lee.tocaDecirMedidas && !ctx.suprimirEmpujeComercial) {
        const conMedidas = conLasMedidasDelVehiculo(salida, lee.vehiculo);
        if (conMedidas !== salida) console.log(`🚗 Conv ${ctx.conversation.id}: se le dicen las medidas de su ${lee.vehiculo.vehiculo}.`);
        salida = conMedidas;
      }
      if (lee.tecnica && !lee.tecnica.contestada(salida)) {
        console.warn(`🧮 Conv ${ctx.conversation.id}: la pregunta de ${lee.tecnica.tema} iba sin contestar; va primero.`);
        salida = `${lee.tecnica.texto}\n\n${salida}`;
      }
      // Dos medidas en el pedido: ninguna en silencio.
      return ctx.suprimirEmpujeComercial ? salida : conTodasSusMedidas(ctx.conversation, salida, ctx.textoDelCliente);
    },
  },
  {
    // El JSON de una herramienta, al final y por la misma razón que el stock y
    // las preguntas de más: quien lo puede dejar pasar es el Ángel Guardián,
    // que reescribe DESPUÉS de todos los candados deterministas.
    nombre: "sin_json_crudo",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const limpio = sinJsonCrudo(texto);
      if (limpio.quitados.length) {
        console.warn(
          `✂️ JSON crudo quitado en la conv ${ctx.conversation.id}: ${limpio.quitados.join(" | ").slice(0, 300)}`,
        );
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "json_crudo",
          priority: "high",
          summary: "El bot casi le manda al cliente el JSON de una herramienta",
          exactReason: limpio.quitados.join(" | ").slice(0, 500),
          suggestedAction: "Revisá el turno: el modelo devolvió el resultado de una herramienta como respuesta.",
          dedupeKey: `json_crudo:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
        });
      }
      return limpio.texto;
    },
  },
  {
    // La trastienda tampoco (simulador Competimotor 18-nov, CM26): «La
    // cotización se bloqueó porque el sistema pide…» salió aprobada por el
    // Guardián. Misma familia que el JSON crudo. Ver domain/sinTrastienda.ts.
    nombre: "sin_trastienda",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const limpio = sinTrastienda(texto);
      if (limpio.quitadas.length) {
        console.warn(
          `✂️ Trastienda quitada en la conv ${ctx.conversation.id}: ${limpio.quitadas.join(" | ").slice(0, 300)}`,
        );
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "json_crudo",
          priority: "high",
          summary: "El bot casi le cuenta al cliente cómo funciona por dentro (una herramienta bloqueada)",
          exactReason: limpio.quitadas.join(" | ").slice(0, 500),
          suggestedAction: "Revisá el turno: el modelo parafraseó el error de una herramienta como respuesta.",
          dedupeKey: `trastienda:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
        });
      }
      return limpio.texto;
    },
  },
  {
    // Ningún local inventado sobrevive el turno.
    //
    // Producción, 27-ago, conv 11302: el bot ofreció «¿Le queda mejor el sector
    // *Quito Norte* o *Quito Sur*?» y Depot Tire no tiene local en el norte. El
    // cliente contestó «en el norte» y el turno siguiente hubo que desdecirse.
    // Va aquí, después del Ángel Guardián, porque ese nombre lo escribió el
    // modelo y el guardián lo dejó pasar. Ver domain/localesInventados.ts.
    nombre: "sin_locales_inventados",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const conLocales = conLocalesReales(texto);
      if (conLocales.inventados.length) {
        console.warn(
          `✂️ Local inventado en la conv ${ctx.conversation.id}: ${conLocales.inventados.join(" | ")}`,
        );
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "local_inventado",
          priority: "high",
          summary: "El bot ofreció un local que no existe",
          exactReason: `Ofreció: ${conLocales.inventados.join(" | ")}`,
          suggestedAction: "Se reemplazó por la pregunta de los dos locales reales. Revisá el turno.",
          dedupeKey: `local_inventado:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
        });
      }
      return conLocales.texto;
    },
  },
  {
    // EL DESCUENTO EN EFECTIVO NO SE NIEGA.
    //
    // Semana del 21-sep, 6 chats: el mismo bot dijo «si paga en efectivo sí hay
    // un descuento adicional en el local» (la política) y, en otros, «el precio
    // es el mismo en efectivo, tarjeta o transferencia» (inventado). El prompt
    // ya trae la política y el modelo la contradice al azar, y el guardián
    // también puede escribir esa negación al reescribir; por eso es un candado,
    // después de él. Corre siempre (no depende de que el cliente pregunte por
    // el pago) y va ANTES de separar la pregunta, porque agrega la política.
    // Ver `niegaDescuentoEnEfectivo` en `domain/datosDelNegocio.ts`.
    nombre: "sin_descuento_negado",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      // AL REVÉS CUANDO EL PRECIO ES EL MISMO CON CUALQUIER PAGO (Depot desde
      // el 8-dic-2026, Manuel: «el precio es el mismo con efectivo o tarjeta, o
      // sea 25 % off para todos»). Lo inventado ahora es AFIRMAR un descuento
      // por efectivo —la política vieja que el modelo, el Guardián o el
      // historial todavía repiten—: esa frase sale y entra la política.
      if (hayPrecioIgualConCualquierPago()) {
        const { texto: limpio, quitadas } = sinDescuentoAfirmado(texto);
        if (!quitadas.length) return texto;
        console.warn(`💳 Conv ${ctx.conversation.id}: se quitó una frase que prometía descuento en efectivo: ${quitadas.join(" | ").slice(0, 300)}`);
        if (niegaDescuentoEnEfectivo(limpio)) return limpio;
        const resto = sinPagoSinRespuesta(limpio, { estricto: true });
        return resto.trim() ? `${politicaDePagos()}\n---\n${resto}` : politicaDePagos();
      }
      // Un negocio sin descuento por efectivo (o sin formas de pago
      // confirmadas) no tiene nada que defender: el candado se apaga y el
      // texto pasa sin tocar, sin la política ni un «---» colgando.
      if (!hayDescuentoEnEfectivo()) return texto;
      const { texto: limpio, quitadas } = sinDescuentoNegado(texto);
      if (!quitadas.length) return texto;
      console.warn(`💳 Conv ${ctx.conversation.id}: se quitó una frase que negaba el descuento en efectivo: ${quitadas.join(" | ").slice(0, 300)}`);
      // Si lo que quedó ya afirma el descuento, con quitar la negación basta.
      if (mencionaDescuentoEnEfectivo(limpio) && !niegaDescuentoEnEfectivo(limpio)) return limpio;
      // Si no, la política entra entera (la misma frase canónica de siempre) y
      // las otras frases de pago salen para que no se lea repetida.
      const resto = sinPagoSinRespuesta(limpio, { estricto: true });
      return resto.trim() ? `${politicaDePagos()}\n---\n${resto}` : politicaDePagos();
    },
  },
  {
    // EL PAGO SE RESPONDE, NO SE DERIVA.
    //
    // Conv 17804 (9-sep), tras una cotización de $1.563:
    //   CLIENTE: «Si se realiza el pago con tarjeta cuanto sube el valor disculpe»
    //   BOT: «El valor de la cotización ya está enviado; no puedo confirmar
    //         recargos de tarjeta por este medio.»
    //   ASESOR, 22 min después: «Con pagos con tarjeta no sube el precio. Y
    //         puede diferir a 3 y 6 meses sin intereses»
    //
    // El dato está impreso en el pie de la pieza que el bot acababa de mandar.
    // Se le puso en el prompt y el modelo siguió derivando al asesor (probado
    // en el simulador el 12-sep), así que va acá: lo que tiene que pasar sí o
    // sí no se le pide al modelo. Ver `domain/datosDelNegocio.ts`.
    nombre: "el_pago_se_responde",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      // EL PRECIO SEGÚN CÓMO PAGA (Manuel, 18-nov-2026, Competimotor): si las
      // llantas de la conversación traen Precio B y C del Excel, la pregunta de
      // pago o de descuento se contesta con los tres precios en UN mensaje, y
      // las frases del modelo sobre pago o descuento salen. Sin esos datos (Depot,
      // o un catálogo subido antes) no se toca nada: sigue lo de siempre.
      // Sprint 2: «está caro» lo contesta `la_objecion_de_precio_se_responde` (efectivo + la más barata + lo incluido).
      if (politica.ventaConDosPrecios && esObjecionDePrecio(ctx.textoDelCliente)) return texto;
      if (catalogoConPreciosPorPago() && preguntaPorPrecioSegunPago(ctx.textoDelCliente)) {
        // Sprint 2 (Competimotor, F-02/F-03): si preguntó por descuento o promoción,
        // el bloque cierra con la línea de la promo VERDADERA (o «el descuento es en
        // efectivo o transferencia») y salen las frases del modelo que afirman una.
        const conPromo = politica.ventaConDosPrecios === true && preguntaPorDescuentoOPromocion(ctx.textoDelCliente);
        const precios = await preciosPorPagoDeLaConversacion(ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente, { conLineaDePromocion: conPromo });
        if (precios) {
          if (politica.ventaConDosPrecios) ctx.preciosPorPagoRespondidos = true;
          const cuotas = /\bcuotas?\b|\bdiferi\w*|\bmeses\b/.test((ctx.textoDelCliente ?? "").toLowerCase()) && politica.cuotasSinIntereses
            ? `\nCon tarjeta de crédito: ${politica.cuotasSinIntereses}.`
            : "";
          // Sale también cualquier otro monto del modelo: debajo de los tres
          // precios, un «Total: $559.96» suelto se lee como un cuarto (sim, 18-nov).
          const resto = sinFrasesDelTema(texto, (f) =>
            preguntaPorPrecioSegunPago(f) || /\bdescuent\w*|\brebaj\w*/i.test(f) || /\$\s?\d/.test(f) || (conPromo && afirmaUnaPromocion(f))).texto
            // Lo que sobra de una frase quitada (un «🤝» suelto) no va solo.
            .split(/\n\s*-{3,}\s*\n/).filter((bloque) => /\p{L}/u.test(bloque)).join("\n---\n")
            .split("\n").filter((linea) => !linea.trim() || /\p{L}|\d/u.test(linea)).join("\n").replace(/\n{3,}/g, "\n\n");
          console.log(`💳 Conv ${ctx.conversation.id}: precio según cómo paga, del catálogo.`);
          return resto.trim() ? `${precios}${cuotas}\n---\n${resto}` : `${precios}${cuotas}`;
        }
      }
      // Sin formas de pago confirmadas en la política no hay respuesta que
      // poner: el texto pasa sin tocar y el bot no promete ninguna.
      if (!hayPoliticaDePagos() || !preguntaPorElPago(ctx.textoDelCliente)) return texto;
      // Descuento en efectivo que el negocio NO confirmó (Competimotor, conv 40,
      // 17-nov): no se niega ni se promete, lo confirma un asesor. El precio de
      // la cotización se queda; las formas de pago no contestan esa pregunta.
      if (!hayDescuentoEnEfectivo() && !hayPrecioIgualConCualquierPago() && preguntaPorDescuentoEnEfectivo(ctx.textoDelCliente)) {
        const resto = sinFrasesDeDescuentoSinDato(texto);
        console.warn(`💳 Conv ${ctx.conversation.id}: descuento en efectivo sin dato del negocio; lo confirma un asesor.`);
        await createBotAlert({
          conversationId: ctx.conversation.id,
          cycle: ctx.conversation.current_cycle,
          type: "descuento_sin_dato",
          priority: "medium",
          summary: "El cliente preguntó si hay descuento en efectivo y el negocio no lo tiene cargado",
          exactReason: `Cliente: «${(ctx.textoDelCliente ?? "").slice(0, 200)}»`,
          suggestedAction: "Contéstele si hay descuento por efectivo. Si lo hay, cárguelo en la política para que el bot lo diga solo.",
          dedupeKey: `descuento_sin_dato:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
        }).catch(() => undefined);
        return resto.trim() ? `${DESCUENTO_LO_CONFIRMA_EL_ASESOR}\n---\n${resto}` : DESCUENTO_LO_CONFIRMA_EL_ASESOR;
      }
      // La frase de pago que no responde sale (12-sep, conv 3, 17:32): la
      // política y «no le puedo confirmar un recargo» llegaron en el mismo
      // turno. Ver `sinPagoSinRespuesta`.
      const limpio = sinPagoSinRespuesta(texto);
      if (limpio !== texto) {
        console.warn(`💳 Conv ${ctx.conversation.id}: se quitó una frase de pago que no daba la respuesta.`);
      }
      // Se pregunta si la RESPUESTA está, no cómo se escapó: el modelo redacta
      // la evasiva distinta cada vez («no puedo confirmar por este medio»,
      // «las condiciones exactas se las confirma el asesor», «se las confirma
      // el asesor en el local»), y perseguir frases es un juego que se pierde.
      // Completa es las dos mitades (Manuel, 12-sep 21:37): con tarjeta no sube,
      // y en efectivo hay descuento que se confirma en el local.
      if (respondeElPagoCompleto(limpio)) return limpio;
      console.warn(`💳 Conv ${ctx.conversation.id}: la respuesta de pago iba incompleta; se pone la política entera.`);
      // El hecho va PRIMERO y el resto del turno se conserva: la pregunta de
      // cierre y los mapas los ponen y los revisan los pasos de siempre. Las
      // otras frases de pago salen para que la política no se lea repetida.
      const sinOtrasFrases = sinPagoSinRespuesta(limpio, { estricto: true });
      return sinOtrasFrases.trim() ? `${politicaDePagos()}\n---\n${sinOtrasFrases}` : politicaDePagos();
    },
  },
  {
    // LA PREGUNTA DEL DÍA VUELVE DESPUÉS DE CONTESTAR EL PRECIO (F-06, revisión
    // final; chat 1790): a «¿Qué día cree que puede ir?» el cliente preguntó
    // «X viernes negro hay más descuento»; el bloque de precios por pago (S2)
    // reemplazó el turno y la pregunta del día no volvió. Si el bot había
    // preguntado el día (`preguntamosElDia` sobre el último saliente, el mismo
    // lector del pipeline), el turno contestó precios y no hay visita
    // registrada, cierra con «¿Puede acercarse hoy o qué día le agendo la cita?».
    nombre: "el_dia_vuelve_tras_el_precio",
    corre: ["respuesta"],
    async aplicar(texto, ctx) {
      if (!politica.casosSueltosF06 || !ctx.preciosPorPagoRespondidos) return texto;
      const [ficha] = await sql<{ visit_date: Date | null }[]>`select visit_date from conversations where id=${ctx.conversation.id}`;
      if (ficha?.visit_date) return texto;
      if (!preguntamosElDia(await lastOutboundText(ctx.conversation.id))) return texto;
      console.log(`📅 Conv ${ctx.conversation.id}: contestó el precio tras la pregunta del día; vuelve la pregunta.`);
      const conElDia = conLaPreguntaDelDia(texto, preguntaHoyOCita(new Date()));
      // Si ya cerraba con la del día, no hay nada que eximir: sale como venía.
      if (conElDia === texto) return texto;
      ctx.preguntaDelDiaQueVuelve = conElDia.split("\n---\n").pop();
      return conElDia;
    },
  },
  {
    // EL DESCUENTO SE CONTESTA CON EL DE SU COTIZACIÓN.
    //
    // Caso 1 de las pruebas de Manuel, 12-sep (conv 3, 17:16):
    //   CLIENTE: «La promoción del 25% q son 103$.64 menos»
    //   BOT: «El local recomendado es Depot Tire Cumbayá… ¿Qué día podría pasar?»
    //
    // El modelo eligió la herramienta del local y su mensaje cerró el turno. El
    // dato está en la cotización del ciclo, así que la respuesta no se le pide
    // al modelo: va primero y el resto del turno se conserva.
    nombre: "el_descuento_se_responde",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      // Si pregunta por el pago («¿cuánto de descuento en efectivo?»), lo contesta la política.
      const delDescuento = hablaDelDescuento(ctx.textoDelCliente);
      // En 4x3, «¿cuánto sale cada llanta?» se contesta con la misma cuenta (9-dic-2026).
      if ((!delDescuento && !preguntaElPrecioPorLlanta(ctx.textoDelCliente)) || preguntaPorElPago(ctx.textoDelCliente)) return texto;
      // Sprint 2 (chat 639): el bloque de precios ya contestó (con su línea de la
      // promo); quitar «sus frases del descuento» le borraba las líneas de precio.
      if (ctx.preciosPorPagoRespondidos) return texto;
      const ahorro = await ahorroVigente(ctx.conversation.id, ctx.conversation.current_cycle);
      if (!ahorro) return texto;
      const en4x3 = seExplicaComo4x3(ahorro);
      if (!delDescuento && !en4x3) return texto;
      // La respuesta REEMPLAZA lo que el modelo dijo del descuento (21:42: «Sí,
      // esa es la idea: el precio ya le quedó en $58.25» confirmaba la cifra
      // equivocada del cliente). Ver `domain/respuestaDelTema.ts`.
      const { texto: limpio, quitadas } = sinFrasesDelTema(texto, (frase) =>
        esFraseDelDescuento(frase)
        // En 4x3 el promedio por llanta no es un precio de la cuenta: sale.
        || (en4x3 && frase.includes(ahorro.precioConDescuento.toFixed(2)))
        // Y los renglones sueltos del modelo («Llanta 4: GRATIS»): la cuenta ya va completa arriba.
        || (en4x3 && /\bllanta\s*\d\b[^\n]*:|\bgratis\b/i.test(frase)));
      const respuesta = respuestaDelDescuento(ahorro, ctx.textoDelCliente);
      console.log(`🏷️ Conv ${ctx.conversation.id}: el cliente habló del descuento; va el de su cotización${quitadas.length ? ` y salen ${quitadas.length} frases del modelo` : ""}.`);
      return limpio.trim() ? `${respuesta}\n---\n${limpio}` : respuesta;
    },
  },
  {
    // «¿TIENEN PROMOCIONES?» EN TEMPORADA (Black Friday de Depot, nov-2026).
    //
    // La respuesta es la lista corta de la promo, armada de la política
    // (`hechosDeTemporada.resumenDeLaPromocion`), una sola vez por ciclo: si
    // ya salió, el modelo contesta lo que pregunte con sus hechos. Reemplaza
    // lo que el modelo dijo de promos o descuentos, igual que el beneficio de
    // redes. Fuera de fechas o en un cliente sin promo, no hace nada.
    nombre: "la_promocion_de_temporada_se_responde",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const resumen = resumenDeLaPromocion({ ahora: ctx.ahora });
      if (!resumen || !preguntaPorLaPromocion(ctx.textoDelCliente)) return texto;
      if (nombraUnServicioDeLaPromo(ctx.textoDelCliente, { ahora: ctx.ahora })) return texto;
      const delBot = await sql<{ content: string | null }[]>`
        select content from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and role='assistant' and coalesce(status, 'sent') <> 'failed'
      `.catch(() => [] as { content: string | null }[]);
      if (yaSalioElResumenDeLaPromocion(delBot.map((m) => m.content), { ahora: ctx.ahora })) return texto;
      ctx.promocionDeTemporadaRespondida = true;
      const { texto: limpio, quitadas } = sinFrasesDelTema(
        texto,
        (frase) => esFraseDeBeneficios(frase) || /black\s*friday|\d+\s*%|descuento/i.test(frase),
      );
      console.log(`🛍️ Promo de temporada contestada en la conv ${ctx.conversation.id}${quitadas.length ? `; salen ${quitadas.length} frases del modelo sobre lo mismo` : ""}.`);
      const resto = sinAsentimientoSuelto(limpio);
      return resto.trim() ? `${resumen}\n---\n${resto}` : resumen;
    },
  },
  {
    // EL BENEFICIO DE REDES, SOLO SI LO PIDEN (Manuel, 12-sep).
    //
    // Hasta el 12-sep salía solo tras cada cotización, desde el final de la
    // cadena, y quedaba DETRÁS de «¿A cuál local le queda mejor ir?»: la
    // pregunta dejaba de ser lo último y sin ella al final no hay botones.
    // Manuel lo probó y decidió: «el mensaje de los beneficios que solo lo
    // mande si preguntan». Va acá, antes de separar la pregunta, y ANTES del
    // turno: así la pregunta sigue cerrando.
    nombre: "el_beneficio_se_responde",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      // Un negocio sin beneficio de redes (política en null) no lo menciona.
      if (!BENEFICIO_DE_REDES || !preguntaPorBeneficios(ctx.textoDelCliente)) return texto;
      // En temporada, «¿tienen promociones?» ya lo contestó la promo; el
      // beneficio de redes va solo si lo nombraron («beneficio», «redes»).
      if (ctx.promocionDeTemporadaRespondida && !nombraElBeneficioDeRedes(ctx.textoDelCliente)) return texto;
      // El beneficio REEMPLAZA lo que el modelo dijo de beneficios o de lo
      // incluido (Manuel, 21:45: el párrafo «Sí. Con la compra se incluye…»
      // repetía lo que la pieza ya dice). Preguntas y menú se quedan.
      const { texto: limpio, quitadas } = sinFrasesDelTema(texto, esFraseDeBeneficios);
      console.log(`🎁 Beneficio de redes contestado en la conv ${ctx.conversation.id}${quitadas.length ? `; salen ${quitadas.length} frases del modelo sobre lo mismo` : ""}.`);
      return limpio.trim() ? `${BENEFICIO_DE_REDES}\n---\n${limpio}` : BENEFICIO_DE_REDES;
    },
  },
  {
    // «ESTÁ CARO» SE CONTESTA (Sprint 2, Competimotor, auditoría 26-nov, F-02).
    //
    //   1303: «Disculpe están muy caras» → repetía la opción 1 y «¿Cuál le cotizo…?».
    //   1762: «El precio esta elevado» → la más económica y otra vez la lista.
    //
    // En un turno: el precio en efectivo o transferencia de lo que vio, la más
    // barata de su medida que alcance y lo incluido (`domain/objecionDePrecio.ts`).
    // Va DESPUÉS del Guardián y de las respuestas de pago/descuento: el texto del
    // modelo se reemplaza entero, así que no depende de que no calque la lista.
    // Sin la perilla `ventaConDosPrecios` (Depot) hay un solo precio: van las más
    // baratas de su medida (23-dic-2026), ver `masBaratasParaLaObjecion`.
    nombre: "la_objecion_de_precio_se_responde",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!esObjecionDePrecio(ctx.textoDelCliente)) return texto;
      if (politica.ventaConDosPrecios !== true) {
        if (ctx.suprimirEmpujeComercial) return texto;
        // Un solo precio (Depot): las más baratas reales de su medida, de una vez.
        // Si en este turno ya salió una cotización, eso es lo que pidió.
        if ((ctx.huella ?? []).some((h) => h.herramienta === "generar_cotizacion" && h.resultado.includes('"enviada":true'))) return texto;
        const barata = await masBaratasParaLaObjecion(ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente!)
          .catch((error) => { console.error("⚠️ No se pudieron buscar las más baratas:", error); return null; });
        if (!barata) return texto;
        // El vendedor ya la nombró con precio: su texto se queda.
        if (texto.toUpperCase().includes(barata.nombreClave.toUpperCase()) && /\$\s?\d/.test(texto)) return texto;
        console.log(`💸 Conv ${ctx.conversation.id}: objeción de precio; van las más baratas de su medida (${barata.nombreClave}).`);
        ctx.ofertaDelTurno = barata.oferta;
        if (!preguntaAlgoMasQueElPrecio(ctx.textoDelCliente)) return barata.texto;
        const [bloque, pregunta] = barata.texto.split("\n---\n");
        return `${bloque}\n---\n${texto.split(/\n-{3,}\n/)[0]}\n---\n${pregunta}`;
      }
      const respuesta = await respuestaAObjecionDeLaConversacion(ctx.conversation.id, ctx.conversation.current_cycle).catch((error) => {
        console.error("⚠️ No se pudo armar la respuesta al «está caro»:", error);
        return null;
      });
      if (!respuesta) return texto;
      console.log(`💸 Conv ${ctx.conversation.id}: objeción de precio; va el efectivo, la más barata de la medida y lo incluido.`);
      return respuesta;
    },
  },
  {
    // EL BOT NO DA SU PROPIO NÚMERO (auditoría 2-6 sep, familia E): cuatro
    // veces mandó «llame al +593 98 280 1766 para indicaciones» — el número
    // por el que el cliente ya está escribiendo. Ver domain/candadosDeTexto.ts.
    nombre: "sin_telefono_propio",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const limpio = sinTelefonoPropio(texto, business.phone);
      if (!limpio.quitado) return texto;
      console.warn(`📵 Teléfono propio quitado en la conv ${ctx.conversation.id}`);
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "telefono_propio",
        priority: "medium",
        summary: "El bot iba a dar su propio número «para llamar» (recortado)",
        exactReason: `Texto original: «${texto.slice(0, 220)}»`,
        suggestedAction: "El cliente ya escribe a ese número; la ubicación se manda con los mapas.",
        dedupeKey: `telefono_propio:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
      }).catch(() => undefined);
      return limpio.texto || null;
    },
  },
  {
    // LOS MAPAS SOLO SALEN DEL BLOQUE CANÓNICO (familia E, conv 15555: el
    // modelo escribió «https://maps.app.goo.gl/» sin nada detrás y el cliente
    // pensó que la tienda estaba en otra ciudad).
    nombre: "sin_mapas_escritos_a_mano",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const canonicas = business.stores.map((s) => s.mapsUrl).filter((u): u is string => Boolean(u));
      const corregido = conMapasCanonicos(texto, canonicas, buildStoreLinksBlock());
      if (!corregido.corregido) return texto;
      console.warn(`🗺️ Link de Maps escrito a mano reemplazado en la conv ${ctx.conversation.id}`);
      return corregido.texto;
    },
  },
  {
    // EL MENÚ DE PRIORIDAD SALE UNA VEZ POR PIEZA Y NUNCA SOBRE UNA SOLA
    // OPCIÓN (familia G). Conv 14976: el cliente preguntó la dirección y el
    // guardián le pegó el menú entero otra vez. Conv 7794: una sola KR608 y
    // «¿qué prefiere priorizar: costo, equilibrio o premium?». Si en el ciclo
    // ya salió el menú después de la última pieza de opciones, o esa pieza
    // trae una sola llanta, el bloque del menú se quita y queda el resto.
    nombre: "sin_menu_repetido",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      // Primero se comprueba si HAY menú en el texto (en cualquiera de las
      // formas en que el modelo lo escribe); recién después, si toca quitarlo.
      const limpio = quitarMenuDePreferencia(texto);
      if (!limpio.quitado) return texto;
      // Si el cliente acaba de contestar el menú, lo que sigue no es el menú.
      if (ctx.textoDelCliente && respuestaDePreferencia(ctx.textoDelCliente)) return texto;
      const [pieza] = await sql<{ id: number; created_at: Date; codes: unknown; escalones: unknown; cantidad: unknown }[]>`
        select id, created_at, metadata->'codes' as codes, metadata->'escalones' as escalones,
          metadata->'cantidad' as cantidad from messages
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
          and metadata->>'piece'='options'
        order by created_at desc, id desc limit 1
      `;
      const codigos = Array.isArray(pieza?.codes) ? new Set(pieza.codes.map(String)) : null;
      const unaSola = codigos !== null && codigos.size <= 1;
      const [menuPrevio] = pieza
        ? await sql<{ id: number }[]>`
            select id from messages
            where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
              and direction='outbound' and created_at > ${pieza.created_at}
              and (content ilike ${`%${MARCA_DEL_MENU}%`} or content ilike ${`%${MARCA_DE_LA_LISTA}%`} or content ilike ${`%${MARCA_DE_LA_LISTA_QUE_INVITA}%`})
            limit 1
          `
        : [];
      // El menú que acompaña a la pieza de ESTE turno es el legítimo: solo se
      // quita cuando ya salió antes en el ciclo (repetido) o cuando la pieza
      // trae una sola opción.
      const piezaDeEsteTurno = pieza && Date.now() - new Date(pieza.created_at).getTime() < 90_000;
      if (!unaSola && (!menuPrevio || piezaDeEsteTurno)) return texto;
      console.warn(`✂️ Menú de prioridad quitado en la conv ${ctx.conversation.id} (${unaSola ? "una sola opción" : "ya enviado"})`);
      if (limpio.texto.trim()) return limpio.texto;
      // El turno era SOLO el menú. Un turno normal nunca se calla: con una
      // sola opción se entrega esa opción; si no, sale el texto original.
      if (unaSola) {
        const codigo = codigos ? [...codigos][0] : null;
        const producto = codigo ? findByCode(codigo) : undefined;
        if (producto) {
          // El precio como lo dejó la pieza (la cuenta si llevaba Black Friday);
          // sin pieza que lo guarde, el del producto para el juego.
          const guardada = Object.values((pieza?.escalones ?? {}) as Record<string, { codigo?: string; precio_con_iva?: number; segunda_llanta?: SegundaLlanta | null } | null>)
            .find((o) => o?.codigo === codigo);
          const cantidadDeLaPieza = Number(pieza?.cantidad) >= 1 ? Number(pieza?.cantidad) : politica.juegoCompleto;
          const dicho = guardada && Number(guardada.precio_con_iva) > 0
            ? precioDeLaOpcionGuardada(politica.promocionDeTemporada,
                { precio_con_iva: Number(guardada.precio_con_iva), segunda_llanta: guardada.segunda_llanta }, { negrita: true })
            : producto.minimumPriceWithTax
              ? precioDelProducto(politica.promocionDeTemporada, producto, cantidadDeLaPieza, { negrita: true }).texto
              : null;
          const precio = dicho ? ` — ${dicho}` : "";
          return `Es la única opción que tengo en su medida: *${producto.brand} ${producto.design}*${precio}.\n---\n¿Se la cotizo? 😊`;
        }
      }
      return texto;
    },
  },
  {
    // CON BLACK FRIDAY NO EXISTE UN «$X c/u» EN FALKEN NI KENDA (auditoría 9-nov:
    // convs 39597, 39731, 18535, 40034, 39573, 40027, 39615, 40082, 39909).
    //
    // La lámina y la cotización dicen «2 × $270.49 + 2 × $108.20 = $757.38» y el
    // texto de al lado «$202.87 c/u» (el precio de hoy) o «$251.59 c/u» (la
    // lista, que el Guardián copió de su "cotización vigente"). Las puertas
    // que arman texto ya lo dicen con `decirPrecioDeLaLinea`; este paso cubre
    // lo que escriba el vendedor o el propio Guardián, y por eso va DESPUÉS de
    // ellos. Lee las líneas con promo que la cotización o la pieza GUARDARON:
    // nunca parsea el texto del bot. Ver domain/sinPrecioPorLlantaConPromo.ts.
    nombre: "sin_precio_por_llanta_con_promo",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      if (!/c\/u|cada\s+una|cada\s+llanta|por\s+llanta|por\s+unidad|la\s+unidad/i.test(texto)) return texto;
      // Fuera de la temporada (fechas o compuerta) el «c/u» es el precio y no se toca.
      if (!promocionVigente(politica.promocionDeTemporada, ctx.ahora)) return texto;
      // La comparativa es «por unidad» por diseño y su política es decisión pendiente
      // de Manuel (bloque C de la auditoría): este turno queda fuera. Se sabe por la
      // herramienta que lo armó, no por el texto.
      if ((ctx.huella ?? []).some((h) => h.herramienta === "enviar_comparacion")) return texto;
      const lineas = await lineasConPromoDelCiclo(ctx.conversation.id, ctx.conversation.current_cycle, ctx.ahora, ctx.textoDelCliente);
      // Segundo respaldo: un «c/u» de una llanta que ninguna pieza ni cotización del ciclo guardó
      // (la que el Guardián sacó del catálogo) se empareja con el catálogo de hoy.
      const respaldo = await respaldoDelCatalogo(ctx.conversation.id, ctx.textoDelCliente, ctx.ahora);
      const { texto: nuevo, cambios } = sinPrecioPorLlantaConPromo(texto, lineas, respaldo);
      for (const c of cambios) {
        console.warn(`💲 Conv ${ctx.conversation.id}: «${c.de}» de ${c.linea} (Black Friday${c.origen === "catalogo" ? ", del catálogo" : ""}) → «${c.a}»`);
        if (c.totalHuerfano) {
          console.warn(`💲 Conv ${ctx.conversation.id}: quedó un importe suelto al lado de la cuenta de ${c.linea} (¿un total viejo?): «${nuevo.slice(0, 160)}»`);
          // Para contarlo en la próxima auditoría. No se intenta borrar del texto (límite conocido).
          await createBotAlert({
            conversationId: ctx.conversation.id,
            cycle: ctx.conversation.current_cycle,
            type: "precio_total_viejo_junto_a_la_cuenta",
            priority: "low",
            summary: "Quedó un total viejo al lado de la cuenta de Black Friday",
            exactReason: `El candado cambió «${c.de}» por la cuenta de ${c.linea}, pero el texto trae otro importe al lado. Enviado: «${nuevo.slice(0, 220)}».`,
            suggestedAction: "Revisa que el importe suelto no contradiga la cuenta; el texto salió tal cual.",
            dedupeKey: `total_viejo_junto_a_la_cuenta:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${c.linea}`,
          }).catch(() => undefined);
        }
      }
      return nuevo;
    },
  },
  {
    // EL REPARTO ASFALTO/TIERRA ES EL DE LA FICHA DEL MODELO (Joaquín, 14-sep,
    // conv 20017: «70 % asfalto / 30 % tierra» de una A/T 4W que es 50/50). Es
    // un número, así que va después del guardián. Ver domain/porcentajeDeUso.ts.
    nombre: "sin_reparto_inventado",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      const limpio = sinRepartoInventado(texto, todasLasLineas());
      if (limpio !== texto) {
        console.warn(`📐 Conv ${ctx.conversation.id}: se quitó un reparto asfalto/tierra que no es el de la ficha del modelo.`);
      }
      return limpio;
    },
  },
  {
    // Los números de cotización, por la misma razón.
    // Ver domain/numerosDeCotizacion.ts.
    nombre: "sin_numeros_de_cotizacion",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto) {
      return sinNumerosDeCotizacion(texto);
    },
  },
  {
    // Y la pregunta, sola en su mensaje. Va LO ÚLTIMO de la cadena: los
    // candados de arriba todavía pueden pegar o reescribir la pregunta del
    // cierre, así que separarla antes no serviría de nada. Manuel, 27-ago:
    // «trata que las preguntas vayan en su propio mensaje».
    //
    // Solo en el turno normal: es la única puerta que parte el texto en varios
    // mensajes (`splitBlocks`). Separar la pregunta donde después se envía todo
    // junto no la separaría — dejaría un «---» a la vista del cliente.
    // LA COTIZACIÓN QUE NO EXISTE NO SE ANUNCIA (conv 13635, 1-sep-2026).
    //
    // Dos turnos seguidos le dijeron al cliente «Le preparo la cotización por 4
    // WINRUN R380… total $342.08» y la tabla `quotes` tenía cero filas. La
    // primera la escribió el rescate del agente (sin herramientas, no podía
    // cotizar); la segunda, el propio Ángel Guardián en su corrección. Por eso
    // esto es un candado al final de la cadena y no una regla más de prompt: si
    // en el ciclo no hay NINGUNA cotización, el texto no puede anunciar una. Se
    // quita el bloque de la promesa y el turno cierra con la pregunta clara de
    // consentimiento («¿Le cotizo la X en MEDIDA?»), que es lo que sí puede
    // cumplir: el «ok» siguiente abre la cotización de verdad.
    //
    // Va ANTES de `pregunta_en_su_propio_mensaje` y de `estructura_del_turno`:
    // agrega contenido, y esos dos le dan la forma. Ver domain/equivalentePendiente.ts.
    nombre: "sin_cotizacion_prometida",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!anunciaCotizacion(texto)) return texto;
      const [existe] = await sql<{ x: number }[]>`
        select 1 as x from quotes
        where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
        limit 1
      `;
      if (existe) return texto;
      const pregunta = await preguntaDeConsentimientoVigente(ctx.conversation.id, ctx.conversation.current_cycle);
      const limpio = sinCotizacionPrometida(texto, pregunta);
      if (!limpio.corregido) return texto;
      console.warn(
        `🛑 Cotización anunciada sin pieza en la conv ${ctx.conversation.id}: se quitó la promesa y se preguntó «${pregunta}»`,
      );
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "cotizacion_prometida_sin_pieza",
        priority: "high",
        summary: "El bot anunció una cotización que no generó (recortado)",
        exactReason:
          `El texto decía que la cotización iba en camino y en el ciclo no existe ninguna. ` +
          `Se quitó la promesa y el turno cerró con «${pregunta}». Texto original: «${texto.slice(0, 300)}»`,
        suggestedAction:
          "El cliente recibió la pregunta, no la promesa. Si dice que sí, la cotización sale en ese turno; si el bot vuelve a prometer, hay una obligación del turno que no se está cumpliendo.",
        dedupeKey: `cotizacion_prometida:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
      }).catch(() => undefined);
      return limpio.texto;
    },
  },
  {
    // EL SEGUIMIENTO QUE ES CALCO DE ALGO YA ENVIADO NO SALE (auditoría 2-6
    // sep, familia A2: 30 seguimientos idénticos a un mensaje anterior en 27
    // chats). La mayoría los escribió el guardián al «corregir» una plantilla
    // inoportuna copiando la despedida que ya estaba en el hilo; el resto son
    // la misma plantilla dos veces. Repetir palabra por palabra lo que el
    // cliente ya leyó no es un recordatorio: es un bot con eco. Va al final,
    // sobre el texto definitivo, porque todo lo anterior puede reescribir.
    nombre: "sin_calco_del_hilo",
    corre: ["seguimiento"],
    async aplicar(texto, ctx) {
      const previos = await sql<{ content: string | null }[]>`
        select content from messages
        where conversation_id = ${ctx.conversation.id}
          and direction = 'outbound' and content is not null
        order by created_at desc, id desc
        limit 60
      `;
      const nuevo = aplanar(texto);
      if (previos.some((p) => aplanar(p.content ?? "") === nuevo)) {
        console.warn(`🔁 Seguimiento suprimido en la conv ${ctx.conversation.id}: calco de un mensaje ya enviado.`);
        ctx.motivoDeSupresion = "calco_del_hilo";
        return null;
      }
      // EL MISMO BLOQUE CON OTRA CABECERA TAMBIÉN ES CALCO (auditoría 9-nov, 2b:
      // 24 chats). «Estas son las opciones…» y «Le dejo otra vez las
      // opciones…» (o lo que el Guardián reescriba: «Le comparto nuevamente…»)
      // traen LAS MISMAS líneas con precio, y el texto entero nunca iguala. Se
      // comparan las líneas de la lista contra lo que ya salió en un SEGUIMIENTO
      // anterior del ciclo (la lista del turno normal no cuenta: el primer
      // seguimiento la puede traer una vez). La plantilla ya manda el 2.º sin la
      // lista (`listaYaEnviada`); esto cubre lo que reescriba el Guardián.
      const lineasDeLista = texto.split("\n").map((l) => l.trim()).filter((l) => /^\d\s*·\s.*\$\s*\d/.test(l));
      if (lineasDeLista.length >= 2) {
        const deSeguimientos = await sql<{ content: string | null }[]>`
          select content from messages
          where conversation_id = ${ctx.conversation.id} and cycle = ${ctx.conversation.current_cycle}
            and direction = 'outbound' and metadata ? 'followUpJobId' and content is not null
        `;
        const yaEnviada = deSeguimientos.some((m) => {
          const dichas = new Set((m.content ?? "").split("\n").map((l) => l.trim()));
          return lineasDeLista.every((l) => dichas.has(l));
        });
        if (yaEnviada) {
          console.warn(`🔁 Seguimiento suprimido en la conv ${ctx.conversation.id}: la misma lista ya salió en un seguimiento anterior.`);
          ctx.motivoDeSupresion = "lista_ya_enviada";
          return null;
        }
      }
      return texto;
    },
  },
  {
    // UN SEGUIMIENTO QUE SOLO DICE «QUEDO PENDIENTE» NO SALE (Sprint 4,
    // auditoría Competimotor 26-nov, chat 1273 — vale para todos los clientes).
    // «Claro, quedo pendiente de su mensaje cuando pueda retomarlo 👍» salió
    // dos veces al otro día: era la corrección del Guardián a un recordatorio
    // que ya no correspondía. Va al final, sobre el texto definitivo, porque el
    // Guardián es el último que reescribe. Ver `seguimientoSinContenido`.
    nombre: "sin_seguimiento_vacio",
    corre: ["seguimiento"],
    silencioEsCorrecto: true,
    async aplicar(texto, ctx) {
      if (!seguimientoSinContenido(texto)) return texto;
      console.warn(`🤐 Seguimiento suprimido en la conv ${ctx.conversation.id}: solo decía «quedo pendiente» («${texto.slice(0, 80)}»).`);
      ctx.motivoDeSupresion = "seguimiento_vacio";
      return null;
    },
  },
  {
    // «CLARO, QUEDO PENDIENTE DE SU CONFIRMACIÓN 👍» NO ES UNA RESPUESTA (F-06 /
    // P2, chat 1273: el cliente dijo que escribe cuando reúna la plata). El
    // mismo criterio que `sin_seguimiento_vacio` (S4), pero en el chat no se
    // calla: se le dice qué queda hecho. Solo con `politica.casosSueltosF06`.
    nombre: "respuesta_sin_quedo_pendiente",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      if (!politica.casosSueltosF06 || !texto.trim() || !seguimientoSinContenido(texto)) return texto;
      const [cot] = await sql<{ x: number }[]>`
        select 1 as x from quotes where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle} limit 1
      `;
      console.log(`🤐 Conv ${ctx.conversation.id}: «quedo pendiente» sin contenido reemplazado.`);
      return cot
        ? "Claro, sin problema 👍 Su cotización queda guardada: cuando esté listo, me escribe por aquí y la retomamos 🤝"
        : "Claro, sin problema 👍 Cuando esté listo, me escribe por aquí y le ayudo con su cotización 🤝";
    },
  },
  {
    // EL «¿CUÁL LE COTIZO…?» QUE TIENE QUE SALIR, SALE (revisión final del
    // 21-oct). El cliente contestó el menú sin elegir y la puerta lo declaró
    // (`ofertaDelTurno.sinElegir`). El paso de antes del Guardián ya dejó la
    // pregunta, pero el Guardián reescribe: si la cambió por «¿Se la cotizo?» o
    // la quitó, el cliente recibía la pregunta equivocada y el turno siguiente
    // leía una oferta de UNA llanta sin código. Lo que tiene que ser cierto va
    // después de quien reescribe. Antes de separar la pregunta: puede agregarla.
    nombre: "menu_sin_elegir_pregunta_cual",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const menu = ctx.ofertaDelTurno;
      if (menu?.clase !== "menu" || !menu.sinElegir) return texto;
      const conLaPregunta = preguntaCualTrasMenuSinElegir(texto, preguntaCualLeCotizo(menu.opciones ?? 3));
      if (conLaPregunta !== texto) {
        console.log(`🔢 «¿Cuál le cotizo…?» restaurada después del Guardián en la conv ${ctx.conversation.id}.`);
      }
      return conLaPregunta;
    },
  },
  {
    // EL LOCAL QUE «LE QUEDA LEJOS» NO SE PROPONE (replay final del 10-nov, 39845
    // r3): a «Cumbayá me queda lejos» salió el mapa de Cumbayá y «¿Qué día cree que
    // puede pasar por *Depot Tire Cumbayá*?». Se dirige al otro local (o, con más
    // de dos, a la pregunta de cuál). Va justo antes de separar la pregunta:
    // después de todo lo que escribe el local (vendedor, Guardián, cierre,
    // ubicación) y antes de los pasos que solo quitan. Lee el mensaje
    // del cliente, nunca el texto viejo del bot. Ver domain/localLejano.ts.
    nombre: "sin_el_local_que_le_queda_lejos",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const lejanos = localesQueLeQuedanLejos(ctx.textoDelCliente);
      if (!lejanos.length) return texto;
      const { texto: limpio, cambiado } = sinElLocalLejano(texto, lejanos);
      if (cambiado) {
        console.log(`📍 Conv ${ctx.conversation.id}: el cliente dijo que ${lejanos.map((l) => l.nombreCorto).join(", ")} le queda lejos; el turno ya no se lo propone.`);
      }
      return limpio.trim() ? limpio : texto;
    },
  },
  {
    nombre: "pregunta_en_su_propio_mensaje",
    corre: ["respuesta"],
    async aplicar(texto) {
      return conPreguntaEnSuPropioMensaje(texto, MAX_BLOCKS).texto;
    },
  },
  {
    // EL CALCO DE HACE UN MOMENTO, LO ÚLTIMO DE TODO.
    //
    // `applyOutboundGuard` ya frena el mensaje idéntico… pero corre ANTES del
    // Ángel Guardián, y el 31-ago (conv 3 c20) fue el guardián quien reescribió
    // el borrador dejándolo idéntico al bloque de locales que había salido 7
    // segundos antes — el cliente recibió los mapas y la pregunta del local dos
    // veces seguidas. La ventana es corta (10 minutos) a propósito: repetir un
    // dato pedido de nuevo media hora después es servicio; repetirlo a los
    // segundos es un bot con eco. Ver domain/calcoReciente.ts.
    nombre: "sin_pregunta_repetida_en_el_turno",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const limpio = sinPreguntaRepetidaEnElTurno(texto);
      if (!limpio.quitadas.length) return texto;
      console.warn(
        `✂️ Pregunta repetida en el turno de la conv ${ctx.conversation.id}: ${limpio.quitadas.join(" | ").slice(0, 200)}`,
      );
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "pregunta_repetida_en_turno",
        priority: "medium",
        summary: "El bot iba a preguntar lo mismo dos veces en el mismo turno (recortado)",
        exactReason:
          `El turno preguntaba dos veces lo mismo con otras palabras. Se quitó: «${limpio.quitadas.join(" | ").slice(0, 300)}»`,
        suggestedAction:
          "El cliente recibió una sola pregunta. Si se repite seguido, el modelo está cerrando dos veces el mismo turno.",
        dedupeKey: `pregunta_repetida_turno:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
      }).catch(() => undefined);
      return limpio.texto;
    },
  },
  {
    // LA FORMA DEL TURNO: [respuesta] [links] [pregunta]. Manuel, 1-sep-2026.
    //
    // Corre después de todos los pasos que agregan o quitan contenido (la
    // ubicación pega los mapas, insistir agrega la pregunta, el guardián
    // reescribe) y ANTES del calco reciente, que compara bloque a bloque contra
    // lo ya enviado: tiene que ver los mismos bloques que van a salir —los
    // links solos, la pregunta sola— o el bloque de mapas repetido se le pasa
    // pegado a un párrafo distinto. Solo en el turno normal, la única puerta
    // que parte el texto en mensajes. Ver domain/estructuraDelTurno.ts.
    nombre: "estructura_del_turno",
    corre: ["respuesta"],
    async aplicar(texto, ctx) {
      const forma = estructurarTurno(texto);
      if (forma.repetidosQuitados.length) {
        console.warn(
          `✂️ Idea repetida en el turno de la conv ${ctx.conversation.id}: ${forma.repetidosQuitados.map((p) => p.slice(0, 80)).join(" | ")}`,
        );
      }
      return forma.texto;
    },
  },
  {
    // EL CALCO DE HACE UN MOMENTO, LO ÚLTIMO DE TODO. Ver domain/calcoReciente.ts.
    nombre: "sin_calco_reciente",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      // Solo del CICLO vigente: tras un reinicio —manual o por inactividad— lo
      // que dijimos antes es de otra conversación, y repetirlo no es pereza
      // sino lo correcto. Sin este filtro, un `/restart` seguido de «hola» se
      // quedaba sin bienvenida: el saludo del ciclo anterior seguía dentro de
      // la ventana de 10 minutos y este candado se comía el bloque entero
      // (simulador, 31-ago: el turno salió sin presentarse, solo con la
      // pregunta suelta «¿Qué medida usa?»).
      const recientes = await sql<{ content: string | null; created_at: Date }[]>`
        select content, created_at from messages
        where conversation_id=${ctx.conversation.id}
          and direction='outbound' and author_kind='bot' and type='text'
          and cycle=(select current_cycle from conversations where id=${ctx.conversation.id})
          and created_at > now() - interval '10 minutes'
        order by created_at desc limit 8
      `;
      // La última lámina o cotización del ciclo: una pregunta de ANTES de ella
      // tenía otro referente y repetirla no es calco (auditoría 9-nov, 39971).
      // Se lee de la metadata de la pieza, no del texto.
      const [pieza] = await sql<{ t: Date | null }[]>`
        select max(created_at) as t from messages
        where conversation_id=${ctx.conversation.id}
          and direction='outbound' and metadata->>'piece' in ('options', 'quote')
          and cycle=(select current_cycle from conversations where id=${ctx.conversation.id})
      `;
      // Si el cliente PIDIÓ los mapas con todas las letras («mándeme las dos»),
      // el bloque de links no es un calco aunque haya salido hace segundos:
      // quitarlo dejaba el texto prometiendo «le dejo nuevamente las dos
      // ubicaciones:» sin nada debajo (simulador, 1-sep 23:14). Solo el
      // bloque de links se salva; el resto del turno sigue bajo el candado.
      const pidioMapas = motivoDeUbicacion(ctx.textoDelCliente ?? "") === "la_pidio";
      // Si acaba de rechazar los días propuestos, la pregunta «¿qué día?» es
      // la respuesta aunque haya salido hace un minuto (conv 3, 7-sep 11:40:
      // el calco se la comió y el turno quedó en «le dejo como referencia»).
      if (pideOtroDia(ctx.textoDelCliente)) return texto;
      const conLink = /https?:\/\//i;
      const vigentes = recientes.filter((m) => !(pidioMapas && conLink.test(m.content ?? "")));
      const ultimaPieza = pieza?.t ? new Date(pieza.t).getTime() : null;
      const resultado = sinBloquesCalcados(
        texto,
        vigentes.map((m) => m.content ?? ""),
        ultimaPieza === null ? vigentes.length : vigentes.filter((m) => new Date(m.created_at).getTime() > ultimaPieza).length,
        // La pregunta del día que volvió tras el precio la puso un hecho de este
        // turno (visita pendiente, contestó otra cosa): no es calco (F-06, 1790).
        ctx.preguntaDelDiaQueVuelve ? [ctx.preguntaDelDiaQueVuelve] : [],
      );
      if (ultimaPieza !== null && sinBloquesCalcados(texto, vigentes.map((m) => m.content ?? "")).calcados.length > resultado.calcados.length) {
        console.log(`🆕 Conv ${ctx.conversation.id}: la pregunta repetida va sobre una lámina o cotización nueva; no es calco y se conserva.`);
      }
      // LA LISTA DICTADA OTRA VEZ EN PROSA (conv 57556, 8-dic-2026): los precios
      // de la lista que salió después de la última lámina no se repiten con otras
      // palabras. Si el turno era SOLO eso, se deja como estaba (nunca mudo).
      const despuesDeLaPieza = ultimaPieza === null
        ? vigentes
        : vigentes.filter((m) => new Date(m.created_at).getTime() > ultimaPieza);
      const base = resultado.calcados.length ? resultado.texto : texto;
      const sinRepetir = base === null || pideQueSeLaRepitan(ctx.textoDelCliente)
        ? { texto: "", quitadas: [] as string[] }
        : sinPreciosYaListados(base, despuesDeLaPieza.map((m) => m.content ?? ""), politica.ventaConDosPrecios ? await opcionesDelMenuDeLaPieza(ctx.conversation.id) : 0);
      if (sinRepetir.quitadas.length && sinRepetir.texto.trim()) {
        console.warn(`✂️ Conv ${ctx.conversation.id}: precios de la lista repetidos en prosa, quitados: ${sinRepetir.quitadas.join(" | ").slice(0, 200)}`);
        if (!resultado.calcados.length) return sinRepetir.texto;
        resultado.texto = sinRepetir.texto;
        resultado.calcados.push(...sinRepetir.quitadas);
      }
      if (!resultado.calcados.length) return texto;
      console.warn(
        `✂️ Calco reciente quitado en la conv ${ctx.conversation.id}: ${resultado.calcados.map((b) => b.slice(0, 80)).join(" | ")}`,
      );
      await createBotAlert({
        conversationId: ctx.conversation.id,
        cycle: ctx.conversation.current_cycle,
        type: "calco_reciente",
        priority: "medium",
        summary: "El bot iba a repetir un mensaje que acababa de enviar (recortado)",
        exactReason:
          `Bloques idénticos a mensajes de los últimos 10 minutos: «${resultado.calcados.join(" | ").slice(0, 300)}»`,
        suggestedAction:
          resultado.texto
            ? "Al cliente le llegó el turno sin la repetición. Nada urgente."
            : "El turno entero era una repetición y no se envió. Revisa si el cliente esperaba algo distinto.",
        dedupeKey: `calco_reciente:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
      }).catch(() => undefined);
      return resultado.texto;
    },
  },
  {
    // AL QUE NO PUEDE VENIR, NI MAPAS NI VISITA.
    //
    // Familia más grande de la auditoría del 8 al 11-sep, 31 errores. El
    // cliente dice que está en Guayaquil, Tulcán, Loja o Santo Domingo, el
    // modelo lo entiende y contesta bien, y los candados de cierre le pegan
    // igual los mapas de Quito y «¿qué día puede pasar?».
    //
    //   conv 18106 · CLIENTE: «Estoy en guayaquil»
    //                BOT: «En Guayaquil no tenemos local de atención…»
    //                BOT: «¿A cuál local le queda mejor ir, Cumbayá o Quito Sur?»
    //
    // Corre sobre TODO lo que sale —respuesta y seguimiento— porque los dos
    // caminos tenían el mismo agujero: en la conv 18025 los mapas salieron en
    // el turno y al día siguiente otra vez en el seguimiento.
    //
    // Va AL FINAL de la cadena a propósito: es lo único que garantiza quitar
    // esas piezas vengan de donde vengan, incluido el candado del cierre que
    // las agrega después del guardián. Y no toca al que anuncia que sube a
    // Quito (conv 18821): ese sí puede coordinar.
    nombre: "sin_visita_si_no_puede_venir",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto, ctx) {
      // Fuera de Quito, o compra a distancia (conv 21766): las dos razones
      // salen de la misma fuente, services/dondeEstaElCliente.ts.
      const sinVisita = await porQueNoPasaPorElLocal(
        ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente,
      );
      if (!sinVisita) return texto;
      const { texto: limpio, quitado } = sinVisitaNiMapas(texto);
      if (quitado) {
        console.log(`🗺️ Conv ${ctx.conversation.id}: el cliente no puede pasar por el local; se quitaron mapas y visita del turno.`);
      }
      // Solo QUITA: si no queda nada, el turno no sale de la cadena. Al cliente
      // que está fuera le contesta `turnoVacio` con la respuesta fija.
      return limpio.trim() ? limpio : null;
    },
  },
  {
    // CON UN SOLO LOCAL NO SE PREGUNTA «¿CUÁL LOCAL?» (Competimotor, F-06, chat
    // 1142). Solo quita. Ver domain/visitaImposible.ts.
    nombre: "sin_cual_local_con_un_solo_local",
    corre: ["respuesta", "retomada", "seguimiento"],
    async aplicar(texto) {
      const limpio = sinPreguntaDeLocalConUnoSolo(texto);
      return limpio.trim() ? limpio : texto;
    },
  },
  {
    // NINGÚN MENSAJE SALE CORTADO CON SU COMA. La red del final: el 12-sep
    // (conv 3, 17:29) salió «Perfecto. Para dejarle todo claro antes de su
    // visita del lunes,». Solo recorta. Ver domain/fraseColgando.ts.
    nombre: "sin_frase_colgando",
    corre: ["respuesta", "retomada"],
    async aplicar(texto, ctx) {
      const { texto: limpio, recortado } = sinFraseColgando(texto);
      if (recortado) console.warn(`✂️ Frase colgando recortada en la conv ${ctx.conversation.id}: «${recortado.slice(0, 120)}»`);
      return limpio;
    },
  },
  {
    // EL PRECIO DE AYER NO SE REPITE SI EL EXCEL LO CAMBIÓ HOY (simulador
    // Competimotor 20-nov, caso s12): el Guardián leyó la cotización del jueves
    // en el hilo y el seguimiento del viernes dijo «$418.60 total» con la llanta
    // ya a otro precio. Al final, después de todo lo que reescribe o escribe un
    // precio. Ver domain/precioViejo.ts.
    nombre: "sin_precio_viejo_de_la_cotizacion",
    corre: ["seguimiento"],
    async aplicar(texto, ctx) {
      return sinPrecioViejoDeLaCotizacion(ctx.conversation.id, ctx.conversation.current_cycle, texto);
    },
  },
  {
    // UN SEGUIMIENTO ES UN SOLO MENSAJE: SIN «---» A LA VISTA (simulador
    // Competimotor 20-nov, caso s12, 2 de 3). En el turno normal `index.ts`
    // parte el texto en mensajes por el «---»; el worker de seguimientos lo
    // manda entero, así que el cliente leía la raya. El Guardián y
    // `cerrarConLaAlternativa` escriben con el separador del turno: aquí, el
    // último paso, cada bloque pasa a ser un párrafo.
    nombre: "seguimiento_en_un_solo_mensaje",
    corre: ["seguimiento"],
    async aplicar(texto) {
      return unSoloMensaje(texto);
    },
  },
];

/** Los bloques separados por «---» como párrafos de un mismo mensaje. */
export function unSoloMensaje(texto: string): string {
  return texto
    .split(/^[ \t]*-{3,}[ \t]*$/m)
    .map((b) => b.trim())
    .filter(Boolean)
    .join("\n\n");
}


/**
 * LA LÍNEA SEGURA CUANDO UN TURNO DE CLIENTE QUEDA VACÍO. No promete nada, no
 * pregunta por local ni día, no trae mapas: vale también para el que no puede
 * pasar por el local. Conv 22481: 5 días de silencio.
 */
export const RESPALDO_TURNO_VACIO = "Le consulto con un asesor y le confirmo por acá 🙌";

export interface SalidaPreparada {
  /** Texto listo para enviar, o `null` si algún candado bloqueó el envío. */
  texto: string | null;
  /** El paso que vació el turno (y se sustituyó por el respaldo), si fue el caso. */
  vaciadoPor?: string;
  /** Qué pasos corrieron, en orden. Para el hub y para las pruebas. */
  pasosCorridos: string[];
}

/**
 * Todo lo que el bot ya le mandó al cliente en este ciclo, con el metadato de
 * las piezas (la imagen de opciones guarda ahí los códigos y los precios de
 * cada escalón). Es el «ya dicho» contra el que se juzga si el guardián está
 * abriendo una venta o repitiendo la que ya existe.
 */
/**
 * La corrección con la alternativa del catálogo ya decidida (5d): si no deja
 * pregunta, sale el respaldo fijo (el hecho + «¿Le muestro las A/T que
 * tengo?»); si ofrece una llanta permitida, la oferta queda declarada para que
 * un «sí» la cotice.
 */
/**
 * UN SOLO LOCAL Y EL CLIENTE PREGUNTÓ DÓNDE QUEDA (Manuel, 18-nov-2026,
 * Competimotor): «Aquí queda nuestro local» con su mapa, y enseguida la
 * pregunta del día — no hay a cuál local ir, así que no hay nada más que
 * decidir. La dirección escrita en prosa se quita: el mapa ya la dice, y
 * salía dos veces (simulador, 18-nov: el guardián la agregó en texto). Con dos
 * o más locales no se llama: Depot sigue por el camino de siempre.
 */
export async function conElLocalUnico(
  texto: string,
  mapas: string,
  conversationId: number,
  /**
   * F-06 / N4 (chat 1456, «Dnd estan ubicados»): salió primero el HORARIO, la
   * oferta otra vez y la dirección al final. Con `primero`, la dirección y el
   * mapa van al frente, y el horario sale solo si el cliente lo preguntó.
   */
  opciones: { primero?: boolean; textoDelCliente?: string | null } = {},
): Promise<string> {
  const local = business.stores[0];
  const normal = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const repiten = [local?.address, local?.referencia]
    .filter((v): v is string => Boolean(v && v.length >= 12))
    .map(normal);
  const sinDireccion = texto
    .split("\n")
    .filter((linea) => linea.includes("http") || !repiten.some((d) => normal(linea).includes(d)))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const preguntoElHorario = /\b(?:horario|hora|horas|abren|cierran|atienden|atencion|domingo|sabado|feriado)\b/
    .test((opciones.textoDelCliente ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  const delTurno = opciones.primero && !preguntoElHorario
    ? sinDireccion
      .split(/\n---\n/)
      .map((b) => b.split("\n").map((l) => l.split(/(?<=[.!?;])\s+/)
        .filter((o) => !/\b(?:\d{1,2}:\d{2}|lunes\s+a\s+viernes|s[aá]bados?\s+de|domingos?\s+cerrado|horario)\b/i.test(o))
        // La ubicación ya va al frente con su mapa: lo que el borrador decía de ella sobra.
        .filter((o) => !/\b(?:estamos\s+en|ubicaci[oó]n|el\s+mapa|aqu[ií]\s+queda\s+nuestro\s+local)\b/i.test(o))
        .join(" "))
        .join("\n").replace(/\n{3,}/g, "\n\n").trim())
      .filter(Boolean).join("\n---\n")
    : sinDireccion;
  const direccion = (local?.address ?? "").replace(new RegExp(`,\\s*${negocio.ciudad}\\s*$`, "i"), "").trim();
  const bloques = opciones.primero
    ? [direccion ? `Estamos en ${negocio.ciudad}: *${local?.name ?? ""}*, ${direccion}.\n${mapas}` : ubicacionDelLocalUnico(undefined, mapas), delTurno]
    : [sinDireccion, ubicacionDelLocalUnico(undefined, mapas)];
  // La pregunta del día va si el turno no pregunta ya otra cosa y la visita
  // no está registrada: dos preguntas en un turno se contestan a medias.
  const [estado] = await sql<{ visit_date: Date | null; con_cotizacion: boolean }[]>`
    select c.visit_date,
      exists(select 1 from quotes q where q.conversation_id=c.id and q.cycle=c.current_cycle) as con_cotizacion
    from conversations c where c.id=${conversationId}
  `;
  if (!estado?.visit_date && !delTurno.includes("?")) {
    bloques.push(buildVisitPlanQuestion({
      conDescuentoAutorizado: false,
      locales: business.stores.map((store) => store.name),
      conCotizacion: Boolean(estado?.con_cotizacion),
      enlaces: false,
    }));
  }
  // Un bloque que quedó solo con el separador (el borrador traía «---» suelto
  // y se le quitó todo lo demás) no se manda: salía «---» como mensaje (simulador 27-nov, 1456).
  return bloques
    .flatMap((b) => (b ?? "").split(/\n\s*-{3,}\s*\n/))
    .map((b) => b.replace(/^\s*-{3,}\s*$/gm, "").trim())
    .filter(Boolean)
    .join("\n---\n");
}

async function cerrarConLaAlternativa(
  texto: string,
  ctx: ContextoDeSalida,
  alternativa: AlternativaDelCatalogo,
  /** Solo lo PODADO se valida: una corrección entera sale como el Guardián la escribió. */
  podada: boolean,
): Promise<string> {
  const bloques = texto.split(/\n\s*-{3,}\s*\n/).map((b) => b.trim()).filter(Boolean);
  const ultimo = bloques[bloques.length - 1] ?? "";
  if (podada && !/\?\s*\S{0,3}\s*$/u.test(ultimo)) {
    // Lo podado que quedó se manda, con la pregunta como bloque al final; el
    // respaldo entero solo si no quedó nada (revisión ronda 1, m4: «Sí, incluye
    // balanceo. Le confirmo con el asesor…» se perdía entero).
    // Con sitio para la pregunta: el turno sale con a lo sumo MAX_BLOCKS mensajes
    // y la del final se cortaría en silencio (revisión ronda 2; como insistirCierre).
    const salida = texto.trim()
      ? composeBlocks(...bloques.slice(0, MAX_BLOCKS - 1), alternativa.pregunta)
      : alternativa.respaldo;
    console.warn(`🧭 Conv ${ctx.conversation.id}: la corrección quedó sin pregunta; se agregó «${alternativa.pregunta}».`);
    await createBotAlert({
      conversationId: ctx.conversation.id,
      cycle: ctx.conversation.current_cycle,
      type: "guardian_correccion_con_respaldo",
      priority: "medium",
      summary: "La corrección del Guardián quedó sin alternativa ni pregunta; salió el respaldo fijo",
      exactReason: `Quedaba: «${texto.slice(0, 200)}». Salió: «${salida.slice(0, 300)}».`,
      suggestedAction: "El cliente recibió el tipo de lo que tenía y la pregunta. Revisa si conviene ofrecerle algo a mano.",
      dedupeKey: `guardian_respaldo:${ctx.conversation.id}:${ctx.conversation.current_cycle}:${Date.now()}`,
    }).catch(() => undefined);
    return salida;
  }
  const oferta = ofertaEnElTexto(ultimo, alternativa.lamina);
  if (oferta?.clase === "una" && oferta.codigo && alternativa.permitidas.some((p) => p.code === oferta.codigo)) {
    ctx.ofertaDelTurno = { ...oferta, medida: oferta.medida ?? alternativa.medida };
  }
  return texto;
}

async function loYaDichoEnElCiclo(
  conversationId: number,
  cycle: number,
): Promise<{ texto: string; preciosMostrados: number[] }> {
  const filas = await sql<{ content: string | null; metadata: { preciosMostrados?: unknown } | null }[]>`
    select content, metadata from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'outbound' and author_kind = 'bot'
    order by created_at desc, id desc
    limit 80
  `;
  return {
    texto: filas
      .map((f) => `${f.content ?? ""}\n${f.metadata ? JSON.stringify(f.metadata) : ""}`)
      .join("\n"),
    preciosMostrados: filas.flatMap((f) =>
      Array.isArray(f.metadata?.preciosMostrados) ? f.metadata.preciosMostrados.map(Number).filter(Number.isFinite) : [],
    ),
  };
}

/** Igualdad de textos como los lee una persona: sin diferencias de espacios. */
const aplanar = (t: string) => t.replace(/\s+/g, " ").trim();

/** Los pasos que le tocan a una puerta, en orden. */
/**
 * La pregunta con la que se reemplaza una promesa de cotización: por la llanta
 * recomendada de la última pieza de opciones del ciclo, con su medida real. Sin
 * pieza —o sin catálogo—, la forma corta y legítima («¿Se la cotizo?»).
 */
async function preguntaDeConsentimientoVigente(conversationId: number, cycle: number): Promise<string> {
  const [pieza] = await sql<{ created_at: Date; metadata: MetadataDePieza | null }[]>`
    select created_at, metadata from messages
    where conversation_id=${conversationId} and cycle=${cycle} and metadata->>'piece'='options'
    order by created_at desc limit 1
  `;
  // La llanta de la pregunta es LA QUE EL CLIENTE ELIGIÓ del menú, si contestó
  // (auditoría 2-6 sep, familia C: a «Premium» se le preguntó por la del
  // medio y a «Costo» por la premium, que terminó cotizada). Ver
  // domain/equivalentePendiente.productoDeConsentimiento.
  const respuestas = pieza
    ? await sql<{ content: string | null }[]>`
        select content from messages
        where conversation_id=${conversationId} and cycle=${cycle}
          and direction='inbound' ${soloLoDelTurno()} and created_at > ${pieza.created_at}
        order by created_at asc, id asc
      `
    : [];
  const codigo = productoDeConsentimiento(pieza?.metadata ?? null, respuestas.map((r) => r.content));
  const producto = codigo ? findByCode(codigo) : undefined;
  if (!producto) return "¿Se la cotizo? 😊";
  return preguntaDeEquivalente({
    recomendacion: `${producto.brand} ${producto.design}`,
    medida: producto.sizeLabel ?? null,
  });
}

export function pasosPara(tipo: TipoDeSalida): PasoDeSalida[] {
  return PASOS.filter((paso) => paso.corre.includes(tipo));
}

/**
 * Pasa el borrador por la cadena que le toca a esta puerta.
 *
 * Nunca lanza por culpa de un paso: si uno falla, el texto sigue con lo que
 * traía. Un candado protege, no rompe el envío — el mismo criterio que ya
 * tenían `applyOutboundGuard` y el Ángel Guardián por separado.
 */
export async function prepararSalida(
  borrador: string,
  ctx: ContextoDeSalida,
): Promise<SalidaPreparada> {
  return correrPasos(pasosPara(ctx.tipo), borrador, ctx);
}

/** El paso que parte la pregunta en su propio mensaje. Después de él, solo se quita. */
const PASO_QUE_SEPARA = "pregunta_en_su_propio_mensaje";

/**
 * Corre una lista de pasos sobre el borrador.
 *
 * DESPUÉS DE SEPARAR LA PREGUNTA, SOLO SE QUITA O SE REORDENA, y lo hace
 * cumplir el código. Hasta el 12-sep era un comentario y una prueba del orden;
 * ese día el paso del beneficio de redes, que corría ahí, agregó un mensaje
 * detrás de la pregunta del local y le quitó los botones (conv 3, 17:16). Si un
 * paso de esa zona agrega texto, su cambio se descarta y queda en el log.
 */
export async function correrPasos(
  pasos: readonly PasoDeSalida[],
  borrador: string,
  ctx: ContextoDeSalida,
): Promise<SalidaPreparada> {
  let texto: string | null = borrador;
  const pasosCorridos: string[] = [];
  let vaciador: PasoDeSalida | null = null;
  ctx.salidaTerminal = false;
  ctx.callarEsteTurno = false;
  const separa = pasos.findIndex((paso) => paso.nombre === PASO_QUE_SEPARA);
  for (const [indice, paso] of pasos.entries()) {
    if (!texto) break;
    pasosCorridos.push(paso.nombre);
    const antes: string = texto;
    try {
      const despues = await paso.aplicar(antes, ctx);
      if (separa >= 0 && indice > separa && despues && !soloQuitaOReordena(antes, despues)) {
        console.error(
          `🚫 El paso ${paso.nombre} agregó texto después de separar la pregunta en la conv ${ctx.conversation.id}: se descarta su cambio.`,
        );
        texto = antes;
      } else {
        texto = despues;
      }
      if (!texto?.trim() && !vaciador) vaciador = paso;
      if (ctx.salidaTerminal) break;
    } catch (error) {
      console.error(`⚠️ El candado ${paso.nombre} falló en la conv ${ctx.conversation.id}:`, error);
    }
  }
  if (texto?.trim()) return { texto, pasosCorridos };
  return await turnoVacio(ctx, pasosCorridos, vaciador, borrador);
}

/**
 * EL ÚNICO DUEÑO DE «EL TURNO QUEDÓ VACÍO».
 *
 * Un turno que nació de un mensaje del cliente (`respuesta`, `retomada`) no
 * puede terminar en nada: las puertas hacían `if (!salida.texto) return` y el
 * cliente esperaba en silencio (conv 22481: `sin_visita_si_no_puede_venir`
 * quitó mapas y visita y no quedó nada; 5 días sin respuesta ni alerta).
 * Se crea una alerta alta con el paso culpable y sale la línea segura, salvo
 * que el paso declare que callar es lo correcto. El seguimiento no contesta a
 * nadie: ahí callar sigue siendo callar.
 */
/** La respuesta fija de fuera de cobertura si el cliente está fuera (con compra a distancia si hay cotización), o null. */
async function respuestaFijaSiEstaFuera(ctx: ContextoDeSalida): Promise<string | null> {
  const motivo = await porQueNoPasaPorElLocal(ctx.conversation.id, ctx.conversation.current_cycle, ctx.textoDelCliente);
  if (motivo !== "fuera_de_cobertura") return null;
  const [cot] = await sql<{ n: number }[]>`
    select count(*)::int as n from quotes where conversation_id=${ctx.conversation.id} and cycle=${ctx.conversation.current_cycle}
  `;
  return respuestaFijaFueraDeCobertura((cot?.n ?? 0) > 0);
}

async function turnoVacio(
  ctx: ContextoDeSalida,
  pasosCorridos: string[],
  vaciador: PasoDeSalida | null,
  borrador: string,
): Promise<SalidaPreparada> {
  const callar: SalidaPreparada = { texto: null, pasosCorridos };
  if (ctx.tipo !== "respuesta" && ctx.tipo !== "retomada") return callar;
  if (vaciador?.silencioEsCorrecto || ctx.callarEsteTurno) return callar;
  // EL QUE ESTÁ FUERA RECIBE LA RESPUESTA FIJA, NO EL RELLENO (replay final del
  // 10-nov, 40082 r1): el Guardián corrigió «Nuestros locales están en Quito…»
  // con día, local y mapas a «Yo vivo en pedernales»; `sin_visita_si_no_puede_venir`
  // lo quitó todo y salía «Le consulto con un asesor…». Va acá y no dentro de la
  // cadena porque después de separar la pregunta los pasos solo quitan (y el
  // código lo hace cumplir): esto es un respaldo, como el de abajo, pero con el
  // texto fijo del perfil y, si hay cotización, la compra a distancia.
  if (vaciador?.nombre === "sin_visita_si_no_puede_venir") {
    // Si la base no contesta, sale el respaldo de siempre: nunca se queda sin nada.
    const fija = await respuestaFijaSiEstaFuera(ctx).catch(() => null);
    if (fija) {
      console.log(`🗺️ Conv ${ctx.conversation.id}: el turno quedó vacío a un cliente fuera de cobertura; sale la respuesta fija.`);
      return { texto: fija, pasosCorridos: [...pasosCorridos, "respuesta_fija_fuera_de_cobertura"], vaciadoPor: vaciador.nombre };
    }
  }
  const quien = vaciador?.nombre ?? (borrador.trim() ? "desconocido" : "borrador_vacio");
  console.error(`🕳️ Conv ${ctx.conversation.id}: el turno quedó vacío por «${quien}»; sale el respaldo y se alerta.`);
  await createBotAlert({
    conversationId: ctx.conversation.id,
    cycle: ctx.conversation.current_cycle,
    type: "turno_sin_respuesta",
    priority: "high",
    summary: "El bot no tenía nada seguro que decir y mandó un respaldo",
    exactReason: `El turno respondía a un mensaje del cliente y el paso «${quien}» dejó el texto vacío.`,
    suggestedAction: "Revisar el chat, contestar lo que el cliente preguntó y reportar el paso.",
    dedupeKey: `turno_vacio:${ctx.conversation.id}:${ctx.conversation.current_cycle}`,
  }).catch((error) => console.error("⚠️ No se pudo crear la alerta de turno vacío:", error));
  return {
    texto: RESPALDO_TURNO_VACIO,
    pasosCorridos: [...pasosCorridos, "respaldo_turno_vacio"],
    vaciadoPor: quien,
  };
}

/**
 * Sprint 1 (auditoría 9-dic): cuántas opciones tiene la lista de la última
 * lámina del ciclo, leído de su metadata (el hecho), para `sinPreciosYaListados`.
 */
async function opcionesDelMenuDeLaPieza(conversationId: number): Promise<number> {
  const [lamina] = await sql<{ metadata: Record<string, unknown> | null }[]>`
    select metadata from messages
    where conversation_id=${conversationId} and direction='outbound' and metadata->>'piece'='options'
      and cycle=(select current_cycle from conversations where id=${conversationId})
    order by created_at desc limit 1
  `;
  return listaDeLaPieza(lamina?.metadata as Parameters<typeof listaDeLaPieza>[0])?.lista.length ?? 0;
}
