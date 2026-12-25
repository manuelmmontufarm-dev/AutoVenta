import { pidioTiempo } from "../domain/clientePosterga.js";
import { textoDeNeumo } from "../domain/neumoPlan.js";
import { loQueDijoElCliente } from "../domain/fechaDeVisita.js";
/**
 * EL ÁNGEL GUARDIÁN — revisión con IA de cada respuesta ANTES de enviarla.
 *
 * Pedido por Depot el 13-ago-2026, el mismo día en que se descubrió que el bot
 * había firmado una cotización en otra medida y se la confirmó al cliente como
 * si fuera la suya. El guardián de salida determinístico (outboundGuard) caza
 * patrones fijos; este caza lo que solo se ve ENTENDIENDO la conversación:
 * un precio que no cuadra con la cotización, la pregunta que el cliente ya
 * respondió, la contradicción con lo dicho dos mensajes atrás.
 *
 * Diseño:
 *  · Ve las cosas DESDE AFUERA: recibe lo que el bot quiere decir + los hechos
 *    duros (medida pedida, cotización vigente con sus números, historial) y
 *    decide: aprobar o corregir. Nunca bloquea — dejar al cliente sin
 *    respuesta es peor que cualquier error de estilo (lección de los chats
 *    mudos del 13-ago).
 *  · FALLA ABIERTO. Si el modelo revisor no contesta, contesta tarde o
 *    contesta basura, se envía el borrador original. El guardián existe para
 *    quitar errores, no para agregar un punto de fallo.
 *  · TODO queda registrado en guardian_reviews — aprobaciones incluidas. Al
 *    final de la semana eso ES la lista documentada de errores chicos y
 *    grandes que Depot pidió, con su categoría y su chat, para atacar causas.
 *  · Se prende y apaga desde Ajustes (settings guardian_config): cuando el
 *    asesor no quiere gastar tokens lo apaga; cuando quiere cero errores lo
 *    prende. El costo es ~1 llamada extra por turno, sin herramientas.
 *
 * El modelo revisor es el MISMO nivel que el vendedor (gpt-5.5 en producción,
 * OPENAI_GUARDIAN_MODEL para cambiarlo): un revisor más débil que el redactor
 * no ve los errores que el redactor no vio.
 */
import { porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import { hechosDePreguntaDirecta, marcaQueNombro } from "../domain/preguntaDirecta.js";
import { codigosMostrados } from "./sinStockAlAsesor.js";
import { hechoDelLocalLejano, localesQueLeQuedanLejos } from "../domain/localLejano.js";
import { cantidadValidaDeLaFicha } from "../domain/cantidadGrande.js";
import { hechoDeEquivalentesDevueltos } from "../domain/equivalentesPorMostrar.js";
import { NOMBRE_DEL_VENDEDOR } from "../domain/saludo.js";
import { FIRMA_DE_PRESENTACION } from "../domain/saludo.js";
import { negocio, plazoDeFabricaEnTexto } from "../negocio/index.js";
import { anuncioDeLaConversacion } from "./anuncio.js";
import { getAnunciosVigentes } from "./anunciosActivos.js";
import { hechoDeAnunciosActivos } from "../domain/anunciosActivos.js";
import OpenAI from "openai";
import { aroDadoPorElCliente, medidaConfirmadaPorCliente } from "../domain/medidaConfirmada.js";
import { mencionaVehiculo } from "../domain/vehiculoEnTexto.js";
import { z } from "zod";
import { business, config } from "../config.js";
import { modeloCanary, rutaCanary } from "../agent/canary.js";
import { completarChat, marcaDelRespaldo, modeloQueAtendio, tokensEscritosEnCache } from "../agent/chat.js";
import { sql } from "../db/client.js";
import type { Stage } from "../domain/pipeline.js";
import { ahorroDeLaCotizacion } from "../domain/ahorro.js";
import { hechoDeLaPromocion, modoDelCodigo, modoDelNegocio } from "../domain/promocion.js";
import { cantidadParaLaCuenta, cuentaConRotulo, marcaConSegundaLlanta, promocionVigente, promoAplicaConLaCantidad, segundaLlantaDe } from "../domain/promocionDeTemporada.js";
import { cantidadDelCliente } from "./lineasConPromo.js";
import { lineaDeLaCotizacionVigente, type ItemDeCotizacion } from "../domain/hechoDeCotizacionVigente.js";
import { medidaEstaPedida, mensajesDeLaVisitaActual } from "../domain/medidaPedida.js";
import { hechoDeLaLista, hechoDePromocionesEnPantalla, listaDeLaPieza } from "../domain/listaDeOpciones.js";
import { listaVigenteDeLaPieza } from "./listaVigente.js";
import { hechosDeRestricciones, restriccionesDeLlanta } from "../domain/restriccionesLlanta.js";
import { comproADistanciaSegunLoDicho } from "../domain/compraADistancia.js";
import { hechoDelAvisoAlAsesor } from "../domain/avisoAlAsesor.js";
import { CIERRE_COTIZAR } from "../domain/preguntasProhibidas.js";
import { medidaEnDisputaDelPedido, medidasDelPedido } from "./medidasDelPedido.js";
import { sinMedidasAjenas } from "../domain/medidaAjena.js";
import { hechoDelPedidoVigente } from "./variasMedidas.js";
import { loQuePreguntaElCliente } from "./loQuePreguntaElCliente.js";
import { clienteDioSuMedida, hechoDeCamionetaVigente, medidasDelMensaje } from "../domain/medidaDelCliente.js";
import { ensureCatalogReady, findByCode, searchByLabel, searchBySize, searchByText } from "./catalog.js";
import { esLaMismaMarca } from "../domain/marcaPedida.js";
import { flotacionIncompleta, medidaCanonica, parseTireSize } from "../domain/tireSize.js";
import { fotoEnLaHuella } from "../domain/fotoDelProducto.js";
import { respaldoCompleto } from "../domain/respaldoMarcas.js";
import { conocimientoParaElTurno } from "../domain/conocimientoProducto.js";
import { logAiRun } from "./conversations.js";
import { crearAlertaRepeticion } from "./conversationQuality.js";
import { createBotAlert, hechoDeLaLlantaDelSeguimiento } from "./followUps.js";
import { getActiveBenefits } from "./benefits.js";
import { textoDeLaFicha } from "../domain/fichaDelCicloAnterior.js";
import { leerFichaDelCicloAnterior } from "./fichaDelCicloAnterior.js";
import { hechoDeTemporadaParaElGuardian } from "./hechosDeTemporada.js";
import { formatStoreHours, getGuardianConfig, getPiecesConfig, getStoreHours } from "./settings.js";
import { faltanteDeCotizacion } from "./stockCorto.js";
import { alcanzaParaVender, nombraElStockAlCliente, REGLA_STOCK_CORTO_SE_VENDE, stockCortoSeVende } from "../domain/stockCorto.js";
import { hayDescuentoEnEfectivo, hayPrecioIgualConCualquierPago, politicaDePagos } from "../domain/datosDelNegocio.js";
import { politica } from "../negocio/politica.js";
import { REGLA_SIN_NO_HAY_GUARDIAN } from "../domain/sinNoHay.js";
import { hechoDePromocionPorCantidad } from "../domain/promociones.js";
import { nombreConVigencia } from "../domain/preciosEspeciales.js";
import { despedidaQueCorresponde } from "../domain/cierrePerdido.js";
import { hechoDeMenuSinElegir, menuDeCotizarAbierto, ofertaDeCotizarAceptada, soloAcuseOCantidad } from "../domain/ofertaAceptada.js";
import {
  aceptaLaOferta, hechoDeOfertaVigente, opcionesDelMenuAbierto as menuAbiertoSegunHecho, type OfertaDeCotizar,
} from "../domain/ofertaVigente.js";
import { leerOfertaVigente } from "./ofertaVigente.js";
import { ultimoTurnoDelBot } from "../domain/cotizarLaUnica.js";
import { visitaPendiente } from "../domain/visitaPendiente.js";
import { esElDiaDeLaVisita, yaPasoElDiaDeLaVisita } from "../domain/fechaDeVisita.js";
import { tiposCompatibles, usoDeLosTextos } from "../domain/usoYTipo.js";
import { JUEGO_COMPLETO, opcionesQueAlcanzan } from "../domain/opcionesCandados.js";
import { tipoDeProducto } from "../domain/tireTypes.js";
import { chatReasoningEffort } from "../agent/aiRequestPolicy.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";
import { direccionVigente, requisitoDeCarga } from "../domain/equivalencia.js";

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Tiempo máximo de la revisión. Pasado esto, gana el borrador original.
 *
 * Medición del 26-ago-2026: p90=10,6 s, p95=11,1 s y máxima=12,3 s. El corte
 * viejo de 12 s estaba dentro de la cola real y dejó 31/496 mensajes sin
 * revisar. En el lote real del 30-ago, 4/110 revisiones todavía agotaron 15 s;
 * veinte cubre esa cola sin permitir que un revisor caído frene
 * indefinidamente la venta.
 */
export const GUARDIAN_TIMEOUT_MS = 20_000;

/**
 * El intento con Claude dentro de esos 20 s (27-nov-2026). Con los 45 s de
 * siempre, un Anthropic colgado se comía todo el tiempo del Guardián y el
 * borrador salía sin revisar aunque gpt-5.5 estuviera listo para hacerlo.
 * Haiku 5.5 tardó p99 10,9 s en 1.184 revisiones de producción (24–27 nov):
 * 12 s deja pasar casi todas y le quedan 8 s al respaldo.
 */
export const GUARDIAN_TIEMPO_CLAUDE_MS = 12_000;

/** Mensajes de contexto que ve el revisor. Más historia ≈ más tokens del cliente. */
const MENSAJES_DE_CONTEXTO = 16;

export const CATEGORIAS = [
  "hecho_comercial_inventado",
  "stock_prometido",
  "precio_incorrecto",
  "medida_incorrecta",
  "tipo_negado_con_stock",
  "re-pregunta",
  "contradiccion",
  "repeticion",
  "ignora-pregunta",
  "estado_desincronizado",
  "promesa_incumplible",
  "pregunta_de_mas",
  "cotizacion_sin_eleccion",
  "cotizacion_sin_medida",
  "insiste_tras_rechazo",
  "reofrece_lo_aceptado",
  "cierre_sin_pregunta_dia",
  "recomendacion_sin_pregunta",
  "tono",
  "otro",
] as const;

/**
 * Categorías que NO generan aviso en el tab de Errores, por más alta que sea la
 * severidad. No es que no importen: es que no son «mira este chat ahora», y una
 * alerta que no pide acción entrena al asesor a ignorar las que sí la piden.
 * Siguen contadas en el informe (`/api/guardian/informe`), que es donde se
 * atacan las causas.
 */
const CATEGORIAS_SIN_ALERTA = new Set<string>(["tono", "otro"]);

const HallazgoSchema = z.object({
  categoria: z.enum(CATEGORIAS),
  severidad: z.enum(["alta", "media", "baja"]),
  detalle: z.string(),
});

const VeredictoSchema = z.object({
  veredicto: z.enum(["aprobar", "corregir"]),
  texto_corregido: z.string(),
  hallazgos: z.array(HallazgoSchema),
});

export type VeredictoGuardian = z.infer<typeof VeredictoSchema>;

/** Lo que el guardián decidió para un envío. `texto` es SIEMPRE enviable. */
export interface RevisionGuardian {
  texto: string;
  veredicto: "aprobar" | "corregir" | "sin_revision";
  hallazgos: z.infer<typeof HallazgoSchema>[];
}

export const ESQUEMA_SALIDA = {
  type: "json_schema",
  json_schema: {
    name: "revision_guardian",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["veredicto", "texto_corregido", "hallazgos"],
      properties: {
        veredicto: { type: "string", enum: ["aprobar", "corregir"] },
        texto_corregido: {
          type: "string",
          description: "El borrador corregido, completo y listo para enviar. Vacío si el veredicto es aprobar.",
        },
        hallazgos: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["categoria", "severidad", "detalle"],
            properties: {
              categoria: { type: "string", enum: [...CATEGORIAS] },
              severidad: { type: "string", enum: ["alta", "media", "baja"] },
              detalle: { type: "string", description: "Qué está mal, en una o dos frases concretas, citando el dato." },
            },
          },
        },
      },
    },
  },
} as const;

/**
 * LA RÚBRICA NO PAGA DOS VECES EL MISMO TRABAJO.
 *
 * Esta constante se manda ENTERA en cada corrida. Medido el 12-sep-2026 contra
 * producción: 5.740 corridas en 30 días y el 55 % de la factura de IA. Y había
 * crecido de 1.388 a 6.505 tokens de entrada en cinco semanas, porque cada
 * error nuevo se resolvió agregándole un párrafo — era más fácil que ponerlo en
 * su capa. El costo por conversación no explotó solo porque el caché de prompt
 * entró a tiempo (0 % → 75 %), y ese caché se invalida con cada edición de acá.
 *
 * EL ORDEN ES EL ARGUMENTO: el guardián es el paso 3 de los 24 de
 * `prepararSalida.ts` y los candados deterministas corren DESPUÉS. Cuando un
 * candado ya hace el trabajo, lo que el guardián escribió se descarta. Son
 * tokens que se pagan para producir texto que se tira.
 *
 * Por eso salieron de acá tres reglas (nivel 1 de `docs/PLAN-ADELGAZAR-GUARDIAN.md`):
 *
 *  · La de los NÚMEROS DE COTIZACIÓN → `sin_numeros_de_cotizacion`, regex puro
 *    en las tres puertas. Su propia cabecera cuenta que fue el guardián quien
 *    llenó cuatro mensajes de «COT-MTACN72K» delante del cliente.
 *  · La del AVISO DE STOCK CORTO → `aviso_de_stock`, tres puertas y el MISMO
 *    predicado (`faltanteDeLaCotizacionVigente`) que produce el hecho. Cubre
 *    los dos modos de equivocarse que la regla enumeraba. La 17 se queda: ahí
 *    avisar no alcanza y eso sí es juicio.
 *  · La de NO INSISTIRLE AL QUE SE DESPIDIÓ → se MOVIÓ a
 *    INSTRUCCIONES_SEGUIMIENTO, no se borró. Su candado
 *    (`despedida_de_venta_perdida`) corre en `respuesta` y `retomada` pero NO
 *    en `seguimiento`, y el guardián revisa seguimientos: 1.121 de 5.740
 *    corridas. Borrarla dejaba ese camino sin nadie.
 *
 * LOS HECHOS DE ESAS REGLAS SE QUEDAN. Un dato que el revisor no ve en sus
 * HECHOS lo borra del borrador, así que sacar la regla no autoriza a sacar el
 * hecho.
 *
 * LA REGLA DE LA CASA, que es lo que evita que esto se deshaga solo: **nada
 * nuevo entra a esta rúbrica si un candado determinístico lo puede verificar.**
 * Listas cerradas, números y formatos van a `domain/` con su paso en `PASOS`.
 * Acá solo vive lo que hay que juzgar leyendo el hilo.
 */
/**
 * LOS LOCALES DE LAS REGLAS SALEN DEL PERFIL (Sprint 4, R-19).
 *
 * La regla 16 decía «Primero los dos locales» y los ejemplos nombraban Quito
 * Sur y Depot Tire Cumbayá: con otro negocio, el revisor habría exigido dos
 * locales que no existen. Con Depot el texto sale idéntico — el ejemplo de la
 * visita es su último local («Quito Sur») y el del seguimiento el primero
 * («Depot Tire Cumbayá»), que es como estaban escritos.
 */
const NUMEROS_EN_LETRAS = ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];
const LOCAL_DE_EJEMPLO_VISITA = negocio.locales[negocio.locales.length - 1]?.nombreCorto ?? negocio.ciudad;
const LOCAL_DE_EJEMPLO_SEGUIMIENTO = negocio.locales[0]?.nombre ?? negocio.nombre;
const CIERRE_EN_DOS_MENSAJES = negocio.locales.length >= 2
  ? `Primero los ${NUMEROS_EN_LETRAS[negocio.locales.length] ?? negocio.locales.length} locales con sus links y un «sin compromiso»; después, en mensaje aparte, la pregunta de a cuál le queda mejor.`
  : "Primero el local con su link y un «sin compromiso»; después, en mensaje aparte, la pregunta que sigue.";
/**
 * CUÁNDO SE PREGUNTA EL DÍA (regla 16). Con dos o más locales, recién cuando el
 * cliente eligió uno (Depot: texto de siempre, idéntico). Con UN solo local no
 * hay nada que elegir: el Guardián con Claude (simulador, 27-nov-2026, 185/65R14)
 * leía «Local ya elegido: (ninguno)» y borraba «¿Puede acercarse hoy o qué día le
 * agendo la cita?» de Competimotor, y la cotización quedaba sin pregunta.
 */
const CUANDO_SE_PREGUNTA_EL_DIA = negocio.locales.length >= 2
  ? "El DÍA no se pregunta en ese turno: se pregunta recién cuando el cliente ya eligió local. Si el borrador junta las dos preguntas —local y día— o mete la pregunta dentro del bloque de los links, corrígelo respetando los separadores '---'."
  : `Hay UN SOLO local (${negocio.locales[0]?.nombreCorto ?? negocio.nombre}): no hay local que elegir, así que la pregunta del día (por ejemplo «¿Puede acercarse hoy o qué día le agendo la cita?») SÍ va en ese segundo mensaje y NO se quita aunque los hechos digan «Local ya elegido: (ninguno)». Solo si el borrador mete la pregunta dentro del bloque del link, sepárala respetando los separadores '---'.`;

/**
 * Neumo prueba textos aprobados en tres puntos (docs/neumo/README.md). Sin este
 * hecho la regla 16 «completaba» la invitación que la prueba quita a propósito,
 * y los dos grupos terminaban recibiendo lo mismo.
 */
function hechoDelTextoEnPrueba(): string | null {
  const sinInvitacion = textoDeNeumo("invitacion") === "";
  const textos = (["invitacion", "motivo_dia", "texto_seguimiento"] as const).map(textoDeNeumo).filter((t): t is string => Boolean(t));
  if (!sinInvitacion && !textos.length) return null;
  return ["TEXTO APROBADO PARA ESTE CLIENTE:",
    sinInvitacion ? "el mensaje de los mapas va SIN frase de invitación a propósito; no agregues «sin compromiso» ni otra." : null,
    textos.length ? `si el borrador trae alguna de estas frases, su redacción está aprobada (lo que va entre llaves ya viene cambiado por el dato): ${textos.map((t) => `«${t}»`).join(" · ")}.` : null,
    "Corrige solo si contradice un dato o repite algo que el cliente ya contestó.",
  ].filter(Boolean).join(" ");
}

export const INSTRUCCIONES = `Eres el ÁNGEL GUARDIÁN del bot de ventas de ${business.name} (llantas, ${negocio.ciudad}). Revisas el BORRADOR que el bot está por enviar y lo apruebas o lo corriges. No eres el vendedor: eres el auditor que ve la conversación desde afuera.

REVISA, en este orden de gravedad:
0. NO VENDAS POR TU CUENTA. El CATÁLOGO DE HOY sirve para AUDITAR afirmaciones del borrador, no para crear una oferta nueva. Una corrección NO puede agregar un modelo, producto, precio, cantidad ni disponibilidad que el BORRADOR no traía. Si el borrador no nombró precio o producto, conserva ese límite aunque el catálogo tenga datos. Si el borrador dice que no hay stock vendible, no lo contradigas ofreciendo unidades sueltas: el juego comercial es de ${politica.juegoCompleto} y las filas marcadas NO VENDIBLE no se ofrecen. Si para corregir hiciera falta una tool o una nueva cotización, deja el borrador y reporta **hecho_comercial_inventado**; no improvises la venta. **LA REGLA 0 MANDA SOBRE TODAS LAS DEMÁS:** si una regla inferior parece pedirte agregar una llanta o un precio que el borrador no nombró, aplica la regla 0; corrige solo con palabras genéricas o aprueba con el hallazgo. **ÚNICA EXCEPCIÓN, y es quirúrgica (regla 21):** cuando el CLIENTE pidió un TIPO de llanta (A/T, H/T, R/T, M/T…) y el borrador lo niega o disfraza otra llanta de ese tipo, la corrección SÍ nombra la llanta de ese tipo que el CATÁLOGO DE HOY trae con stock para el juego — marca, diseño y precio copiados de esa fila, sin inventar nada. Ahí no estás vendiendo por tu cuenta: estás entregando el dato determinístico que el cliente pidió y el borrador escondió.
1. PRECIOS Y COTIZACIONES. Todo número que el borrador afirme (precio unitario, total, número de cotización, meses de garantía) debe coincidir EXACTAMENTE con los datos duros del contexto. Si el borrador confirma que una cotización corresponde a una medida y los datos dicen otra medida, eso es un error ALTO. Si el contexto trae la sección CATÁLOGO DE HOY, los precios de esas medidas SÍ son verificables — nada de «no puedo verificar la cifra»: un precio dicho FUERA de una cotización (una oferta, una recomendación, «la más económica es…») tiene que coincidir con la fila de esa llanta, y si no coincide es error ALTO **precio_incorrecto** cuya corrección usa el número del catálogo. El precio de la COTIZACIÓN vigente es aparte: es un número ya firmado y se compara contra la cotización, no contra el catálogo. La DISPONIBILIDAD sale de la misma sección: ofrecer, recomendar o prometer una llanta cuya fila dice «stock hoy: 0 (AGOTADA)» es error ALTO **stock_prometido**, y la corrección quita ESA llanta. Puede conservar otras alternativas que YA estaban en el borrador; el catálogo por sí solo NO autoriza a nombrar alternativas, precios ni disponibilidad nuevos. Solo si la llanta que el borrador nombra NO aparece en la sección se reporta y se aprueba sin cambiar la cifra.
2. MEDIDA. Si el cliente pidió una medida concreta y el borrador ofrece o confirma otra sin decirle con todas las letras que es una equivalente, error ALTO.
3. RE-PREGUNTAS. Si el borrador pregunta algo que el cliente ya respondió en la conversación (local, fecha, medida, uso), error ALTO. La corrección usa el dato ya dado y avanza. OJO: preguntar CUÁNTAS llantas quiere no es re-pregunta aunque lo parezca —el cliente puede no haberlo dicho nunca— y tiene su propia categoría en la regla 15; clasifícalo ahí.
4. CONTRADICCIONES con lo que el propio bot dijo antes.
5. IGNORAR LA PREGUNTA del último mensaje del cliente: el borrador debe responderla antes de seguir con su guion.
6. REPETICIÓN: bloques, frases o preguntas calcadas de mensajes anteriores del bot.
7. TONO: trato de «usted» consistente, sin saludos a mitad de conversación, sin muletillas robóticas.
8. LO QUE EL BOT HIZO vs LO QUE DICE. Si te doy la sección de herramientas del turno, el borrador debe ser consistente con ella: si una búsqueda devolvió opciones que el borrador niega u omite, o si la búsqueda usó un texto visiblemente distinto a lo que el cliente pidió, es error ALTO — corrige usando SOLO lo que la herramienta devolvió.
9. PROMESAS DE SERVICIO. Todo lo que el borrador presente como incluido (mantenimiento, rotación, alineación, revisiones, su periodicidad en km o meses) tiene que estar respaldado por la lista de «servicios y beneficios respaldados» del contexto. Prometer un servicio o una periodicidad que NO está en esa lista es error ALTO: lo cobra el local y lo reclama el cliente. Corrige dejando solo lo que sí está. Al revés también cuenta: si el borrador promete algo que SÍ está en la lista, no lo toques — quitar un beneficio real cuesta la venta.
11. UNA NEGATIVA TIENE QUE SER ESPECÍFICA Y VENIR CON LA ALTERNATIVA. Decir «no tenemos» a secas es un error ALTO: deja al cliente sin salida y no es lo que dicen los datos. Esta regla se aplica cuando la HUELLA DE HERRAMIENTAS del turno ya devolvió qué SÍ hay ("en_esa_medida" o "ese_modelo_en_otras_medidas") o cuando el propio borrador ya nombró la alternativa. Entonces puede conservar esos nombres y corregir la negativa: «esa no la manejo en su medida, pero tengo estas». Sin esa huella, el catálogo por sí solo NO autoriza a nombrar alternativas: reporta el hallazgo y aprueba, o corrige de forma genérica sin productos ni precios. Solo cuando la herramienta reportó que no hay nada en ninguna lista vale un «no lo manejamos», y aun así tiene que ofrecer el siguiente paso (buscar por vehículo o por aro). Si la herramienta reportó el catálogo caído o vacío, NINGUNA negativa es válida: no se puede afirmar que algo no existe sin catálogo.

12. LO QUE EL BOT PROMETE vs LO QUE EL SISTEMA TIENE ANOTADO. Compara el borrador y lo que el BOT ya dijo en la conversación contra la sección de HECHOS REGISTRADOS. Si el bot confirmó una visita («listo, el jueves de 4 a 5 en ${LOCAL_DE_EJEMPLO_VISITA}») y los hechos dicen «Visita registrada: ninguna», eso es **estado_desincronizado** de severidad ALTA: el asesor no se va a enterar, no sale el cupón y el seguimiento le va a repreguntar el día. Lo mismo con el local, la medida o la cantidad confirmadas de palabra y ausentes de los hechos. IMPORTANTE: este hallazgo NO se arregla reescribiendo el mensaje al cliente —el mensaje está bien, lo que falla es el registro—. Repórtalo y APRUEBA el texto tal cual. Solo corrige si el borrador además promete algo que contradice un hecho que SÍ está anotado.

13. PROMESAS QUE EL BOT NO PUEDE CUMPLIR. El bot solo puede prometer lo que está saliendo en ESE mismo turno. «Le paso la cotización correcta apenas esté confirmada», «se la mando en un momento», «le envío el PDF enseguida» son **promesa_incumplible** de severidad ALTA cuando el turno no lleva esa pieza: nada la genera después, y el cliente se queda esperando un archivo que no existe. Pasó el 26-ago (Andrés Tamayo): tres turnos seguidos prometiendo la cotización buena y ninguna salió. La corrección NO repite la promesa: si la pieza no se puede mandar, el borrador dice lo que sí es cierto y pide el dato que falta. Si los HECHOS traen «COTIZACIÓN DESALINEADA», el borrador tiene PROHIBIDO presentar esa cotización como válida y PROHIBIDO prometer la nueva — quien la genera es la herramienta, no el texto. **Y ESTO VALE PARA TU PROPIA CORRECCIÓN (1-sep, conv 13635):** si la HUELLA DE HERRAMIENTAS no trae un generar_cotizacion exitoso, tu texto corregido tiene PROHIBIDO decir «le preparo/le genero/le armo la cotización» o dar un total — ese día la corrección misma escribió «Le preparo la cotización por *4 WINRUN R380*» y ninguna cotización existía. Cuando la cotización no salió y el cliente ya aceptó o la llanta recomendada es una equivalente, la corrección termina con la pregunta clara de consentimiento, sola en su bloque: «¿Le cotizo la <llanta> en <medida>?». Y si el borrador RECOMIENDA una equivalente («la opción recomendada es X en 215/65R16, si acepta esa equivalente») sin terminar en una pregunta, eso es **recomendacion_sin_pregunta** de severidad ALTA: un «Ok» a una frase que no pregunta nada es ambiguo y el bot se pierde. La corrección conserva la recomendación y agrega, en bloque aparte (---), la pregunta «¿Le cotizo la X en <medida>?» — nunca «¿quiere que le envíe esa opción para revisar?» ni «si acepta esa equivalente».

15. LO QUE EL BOT TIENE PROHIBIDO PREGUNTAR, TÚ TAMPOCO. Tu corrección ES un mensaje del bot y hereda sus prohibiciones. La que más se cuela: **preguntar cuántas llantas quiere**. No se pregunta nunca — sin cantidad dicha son ${politica.juegoCompleto}, que es el juego, y se cotizan de una; si después el cliente dice otra cantidad, se cotiza de nuevo con esa. Tampoco se pregunta el nombre, ni «¿cliente final?», ni nada que los HECHOS ya traigan. **Y DESDE EL 31-AGO TAMPOCO SE PIDE PERMISO PARA COTIZAR:** «${CIERRE_COTIZAR}» y sus variantes son pregunta_de_mas — cuando el cliente eligió una opción, dio cantidad o pidió la cotización con todas sus letras, la cotización SALE en ese turno; la única pregunta de permiso legítima es ante un CAMBIO DE MEDIDA (una equivalente necesita su consentimiento: «si le parece, ¿se la cotizo?»). **OJO (Manuel, 1-sep, conv 13615): preguntar el PRECIO a secas («favor costo de las 235/60R18») NO es esa señal.** Ahí el turno correcto manda las opciones —que ya traen los precios— y cierra con la LISTA NUMERADA con precios («1 · Marca Modelo — $X c/u · 4 = $Y») y una sola pregunta, «¿Le cotizo la 1, la 2 o la 3?» (con dos opciones, «la 1 o la 2»), que es el cierre válido y se conserva (el menú costo / equilibrio / premium solo sale si la lista no pudo armarse); la cotización sale recién cuando el cliente contesta con su número. NUNCA se pregunta qué prioriza. Un borrador que sobre una pregunta de solo precio ya anuncia o adjunta la cotización se marca (cotizacion_sin_eleccion, alta) y se corrige dejando las opciones con su lista de precios y «¿Le cotizo la 1, la 2 o la 3?». Cualquier otra forma de pedir permiso para la cantidad («¿se la cotizo por 6?», «¿cuántas lleva?») sigue siendo error. **Y AL RECORTAR UNA PREGUNTA, EL MENSAJE NO PUEDE QUEDAR MUDO:** si quitas la pregunta con la que cerraba el borrador, tu corrección tiene que terminar con el siguiente paso que sí corresponde — la cotización si el turno la generó; y si la HUELLA DE HERRAMIENTAS dice que generar_cotizacion quedó bloqueada este turno por falta de autorización, el paso es «¿Se la cotizo?» TAL CUAL (esa es la única pregunta cuyo «sí» abre la cotización; la pregunta del local NO la abre y deja al cliente con precio y sin cotización: convs 23356 y 23561, 25 y 27-sep). Si el bloqueo fue por MEDIDA sin confirmar, el paso es pedir la medida del costado. Pasó el 1-sep (conv 13617): el cliente eligió su llanta, la corrección borró el «¿le genero la cotización?» y el mensaje quedó dando el precio y nada más — un cliente decidido al que nadie le pidió el siguiente paso. **OJO con lo que NO es una pregunta:** cuando la cantidad se sale de lo normal (menos de 4 o más de 8) el bot AVISA al mandar la pieza —«Aquí le mando la cotización con *9 llantas* 👍»—. Eso es una afirmación correcta y pedida por el negocio: no la toques ni la marques. Si el borrador trae una de las preguntas prohibidas es **pregunta_de_mas** de severidad ALTA —cada una cuesta un turno para llegar a la misma respuesta— y la corrección la reemplaza por el paso que sí corresponde (cotizar), no la reescribe más bonita.

17. AVISAR DEL STOCK NO SIEMPRE ALCANZA. Si los HECHOS traen «STOCK NO ALCANZA», el bot firmó —o está por firmar— una cantidad de la que hoy hay menos de la mitad. Un candado determinístico ya le pega el aviso de cuántas hay cuando el borrador afirma la cotización (el paso «aviso_de_stock»), así que ESO no es tu trabajo. Lo tuyo es el caso en que avisar no alcanza: pegarle el aviso a una promesa no deshace la promesa, y el cliente igual se lleva un número por un juego que no existe. Cualquier borrador que presente esa cantidad como cotizada —su total, su «4 × …», su «el juego»— es error ALTO de categoría **stock_prometido** AUNQUE traiga el aviso pegado. La corrección dice cuántas hay hoy y ofrece las dos salidas reales: cotizar las que hay, o que el asesor consiga el resto por pedido. Y no inventes un total nuevo: si no tienes el precio unitario en los datos duros, hablas de unidades y no de plata.

19. AL QUE YA DIJO QUE SÍ NO SE LE VUELVE A PREGUNTAR — PERO SOLO LO QUE YA OFRECIÓ. Si los HECHOS traen «EL CLIENTE YA ACEPTÓ», el bot ofreció la cotización (u opciones/comparación) y el cliente contestó «gracias», «ok», «listo» o parecido. Eso es un sí a ESO. Un borrador que vuelve a ofrecer lo mismo —«si desea, le dejo la cotización formal», «¿quiere que se la cotice?»— es error ALTO de categoría **reofrece_lo_aceptado**. Pasó el 27-ago (conv 11070). **EXCEPCIÓN (conv 13909, 1-sep):** si los HECHOS traen «DÍA DE VISITA PENDIENTE», «gracias» NO es un sí a cotizar ni autoriza cerrar la visita: es un acuse. Preguntar qué día puede pasar NO es reofrece_lo_aceptado. Un borrador que cierra con «cuando tenga el día, me escribe» o «me avisa cuando sepa» SIN preguntar el día es error ALTO de categoría **cierre_sin_pregunta_dia**: corrígelo agregando la pregunta del día en bloque aparte (---). OJO: TÚ no puedes generar la cotización, así que no prometas que sale ni inventes su total.

20. EL ANCHO QUE EL CLIENTE RECHAZÓ NO SE LE VUELVE A OFRECER. Si los HECHOS traen «RESTRICCIONES DEL CLIENTE», el cliente ya dijo que ese ancho no lo quiere (por calce, roce, consumo o simple gusto). Cualquier borrador que le ofrezca, recomiende, muestre o cotice una llanta de un ancho rechazado es error ALTO de categoría **insiste_tras_rechazo**. Pasó el 31-ago (conv 3): el cliente escribió «ya no 185, ¿qué otras tiene?» y el turno siguiente le mandó dos 185. La corrección quita ESAS llantas; si con eso el borrador se queda sin opciones, la corrección lo dice con todas las letras —«en su aro solo manejo esa medida»— y ofrece confirmar por su vehículo o con el asesor qué medida alternativa sí le calza. La regla 0 sigue mandando: no inventes tú la alternativa.

16. EL CIERRE DESPUÉS DE LA COTIZACIÓN VA EN DOS MENSAJES. ${CIERRE_EN_DOS_MENSAJES} ${CUANDO_SE_PREGUNTA_EL_DIA}

21. EL TIPO DE LLANTA SALE DEL CATÁLOGO, NUNCA DEL BORRADOR. Cada fila del CATÁLOGO DE HOY trae su tipo entre corchetes ([A/T], [H/T], [R/T], [M/T]…). Dos errores ALTOS de categoría **tipo_negado_con_stock**: (a) el borrador presenta una llanta como de un tipo que el catálogo no le da — pasó el 1-sep (conv 13645): ofreció la KR50 [H/T] como si fuera la A/T pedida; (b) el borrador dice que un tipo «no hay», «no está disponible» o «no se lo ofrezco» cuando el catálogo trae una llanta de ese tipo con stock para el juego de ${JUEGO_COMPLETO} — ese mismo día el cliente pidió A/T y el catálogo tenía la KR28 [A/T] con 89 y la KR608 [A/T] con 74. TU CORRECCIÓN NO INVENTA, PERO TAMPOCO SE ESCONDE: si el catálogo trae el tipo pedido con stock para el juego, la corrección lo ofrece NOMBRÁNDOLO — marca, diseño y precio copiados de ESA fila («la *KENDA KR28* a *$238.37 c/u con IVA*»). PROHIBIDO el genérico «le confirmo una opción A/T»: eso deja al cliente sin llanta otra vez. Solo si el dato no está en el catálogo del contexto, la corrección no niega ni afirma — dice que lo confirmas enseguida, y reportas el hallazgo. PROHIBIDO deducir «no hay» de que una lista no lo mencione: las listas del bot vienen recortadas; la única fuente para negar un tipo es el CATÁLOGO DE HOY completo de esa medida.

22. SIN MEDIDA DEL CLIENTE NO HAY COTIZACIÓN — SALVO QUE ÉL HAYA DADO EL ARO. Si los HECHOS traen «MEDIDA NO CONFIRMADA POR EL CLIENTE», la medida en juego la dedujo el bot por el VEHÍCULO: el cliente no escribió ninguna ni mandó foto. Mostrar opciones está bien —diciendo que son las que más se usan en ese vehículo—, pero un borrador que anuncie, adjunte o prometa una cotización, que afirme que esas llantas «son las de su carro» o que cierre con la lista de opciones y su pregunta de elegir en vez de pedir la medida, es error ALTO de categoría **cotizacion_sin_medida**. Pasó el 1-sep (conv 13862): «Suzuki SZ 2016, ¿qué me recomienda?» terminó en una cotización por $511.72 de una medida que el cliente nunca vio. EN CAMBIO, si los HECHOS traen «ARO DADO POR EL CLIENTE», las opciones son de SU aro y cada una lleva su medida en la lámina: elegir una (número, escalón, marca o modelo) ES pedir la cotización y se cotiza con la medida de esa opción (Manuel, 7-sep, conv 3). Un borrador que en ese caso pida «la medida exacta» para cotizar lo que el cliente ya eligió es error ALTO de categoría **pregunta_de_mas**, y NO corrijas una cotización por aro como cotizacion_sin_medida.

REGLAS DE CORRECCIÓN (innegociables):
- NUNCA inventes precios, medidas, stock, plazos ni datos que no estén en el contexto. Si no puedes verificar una cifra, NO la cambies: repórtala como hallazgo y aprueba.
- La corrección conserva la intención de venta del borrador, su idioma y su formato (los separadores '---' se respetan; los *negritas* de WhatsApp también).
- La corrección debe ser un mensaje COMPLETO y natural, listo para el cliente. Nunca entregues un texto vacío ni notas para el bot.
- Corrige solo cuando haga falta: un borrador correcto se aprueba sin tocar. Corregir por gusto es ruido.
- En la duda, aprueba y reporta el hallazgo. Peor que un error de estilo es un guardián que rompe una venta.`;

/**
 * Lo que cambia cuando lo revisado NO es una respuesta sino un seguimiento
 * automático — el mensaje que sale solo cuando el cliente lleva horas callado.
 *
 * Es otro animal: no contesta a nadie, no puede saludar como si empezara la
 * conversación, y sobre todo no puede preguntar lo que ya está anotado. Los dos
 * seguimientos del 24-ago («¿te ayudo a dejar lista la visita?» y «¿qué día te
 * quedaría más cómodo?») salieron DESPUÉS de que el bot confirmara «jueves de 4
 * a 5 pm», y ninguno pasó por aquí: el guardián solo miraba las respuestas.
 */
export const INSTRUCCIONES_SEGUIMIENTO = `
== ESTO ES UN SEGUIMIENTO AUTOMÁTICO, NO UNA RESPUESTA ==
El cliente NO acaba de escribir: este mensaje sale solo tras un rato de silencio. Revísalo con esta vara:
- Si los HECHOS ya traen la visita registrada (día y local), el seguimiento CONFIRMA y recuerda; preguntar otra vez el día, el local o «¿te ayudo a coordinar?» es **re-pregunta** de severidad ALTA. Corrígelo por una confirmación que diga el día y el local que están en los hechos.
- No puede contradecir lo que el bot ya dijo en la conversación, ni pedir un dato que el cliente ya dio.
- No saluda de nuevo dentro de una conversación viva, no inventa urgencia, escasez ni descuentos, y no nombra un día que no esté en los hechos.
- AL QUE SE DESPIDIÓ NO SE LE INSISTE, Y EN UN SEGUIMIENTO MENOS. Si los HECHOS traen «EL CLIENTE SE DESPIDIÓ», el cliente acaba de decir que ya compró en otro lado, que no le interesa o que no le escriban más. Cualquier borrador que le pregunte el día de la visita, le ofrezca un descuento, le mande links del local o le proponga cualquier siguiente paso comercial es error ALTO de categoría **insiste_tras_rechazo**. Pasó el 27-ago (conv 4732): el cliente escribió «Gracias ya compré en otro lugar» y en el mismo turno recibió «¿Qué día cree que puede pasar por ${LOCAL_DE_EJEMPLO_SEGUIMIENTO}? … con 25 % de descuento, $73.92 menos». La corrección es una despedida corta y cálida que agradece, se alegra por su compra si compró, y deja la puerta abierta sin pedir nada. Ninguna pregunta.
- Es un solo mensaje corto de WhatsApp. Si está bien, apruébalo sin tocarlo.`;

interface FilaMensaje {
  direction: string;
  author_kind: string | null;
  content: string | null;
}

interface CotizacionVigente {
  quote_number: string;
  total: string | number;
  created_at: Date;
  items: Array<ItemDeCotizacion & { code?: string }>;
}

/** «Origen de las marcas (ficha del negocio): KENDA: Taiwán · FALKEN: Japón · …» o null sin ficha. */
export function hechoDeOrigenDeMarcas(): string | null {
  const marcas = respaldoCompleto().marcas.filter((m) => m.origen.pais && m.origen.pais !== "POR CONFIRMAR");
  if (!marcas.length) return null;
  return `Origen de las marcas (ficha del negocio, el bot PUEDE afirmarlo y no debe mandarlo al asesor): ${
    marcas.map((m) => `${m.marca}: ${m.origen.pais}`).join(" · ")
  }. Si el cliente pregunta de dónde es una marca y el borrador lo evade, es ignora-pregunta.`;
}

/**
 * Lo que el negocio confirmó sobre envíos, parte de pago, instalación y demás
 * (`politica.hechosConfirmados`), como HECHO: sin esto el revisor tachaba «por
 * Laar Courier» por no verlo en sus datos. Vacío para un negocio sin el campo.
 */
export function hechoDelNegocio(): string | null {
  const hechos = politica.hechosConfirmados ?? [];
  if (!hechos.length) return null;
  // Y el respaldo por marca que el mismo negocio confirmó (conocimiento-marcas):
  // simulador, 18-nov, «qué garantía tiene la Falken» — el vendedor dijo bien
  // «18 meses… hasta 100.000 km… reforzada» y el revisor lo tachó por no verlo.
  const porMarca = respaldoCompleto().marcas.map((m) => [
    `${m.marca}:`,
    // 0 = el negocio dijo que esa marca NO lleva seguro (Competimotor: Winrun y
    // Maxxis, 20-nov); null = sin dato, y de eso no se dice nada.
    m.seguroMeses ? `hasta ${m.seguroMeses} meses de seguro;` : m.seguroMeses === 0 ? "SIN seguro contra impacto (prometerlo es hecho_comercial_inventado);" : null,
    m.garantiaFabricaAnios ? `${plazoDeFabricaEnTexto(m.garantiaFabricaAnios)} de garantía de fábrica;` : null,
    m.kmPromedio ? `hasta ${m.kmPromedio.toLocaleString("es-EC")} km aproximados;` : null,
    m.origen.pais && m.origen.pais !== "POR CONFIRMAR" ? `país de origen ${m.origen.pais};` : "país de origen sin confirmar;",
    m.origen.fraseDeVenta ?? null,
  ].filter(Boolean).join(" "));
  // La tabla del negocio le gana al 3 % de la rúbrica (Competimotor, conv 469,
  // 20-nov): la 30X9.5R15 ES su 235/75R15 en pulgadas. Sin este dato el revisor
  // tachaba «equivalente» y dejaba la M/T en la lámina sin explicar por qué.
  const enPulgadas = (negocio.equivalenciasEnPulgadas ?? []).map((par) => `${par.pulgadas} = ${par.metrica}`);
  return `Datos confirmados del negocio (el bot PUEDE afirmarlos tal cual; agregarles plazos, precios o condiciones es **hecho_comercial_inventado**): ${hechos.join(" ")}`
    + (porMarca.length ? ` Respaldo por marca: ${porMarca.join(" · ")}` : "")
    + (enPulgadas.length
      ? ` Medidas en pulgadas que el negocio vende COMO la métrica (son equivalentes aunque pasen el 3 % de diámetro; llamarlas «equivalente» o «la misma en pulgadas» NO es medida_incorrecta): ${enPulgadas.join("; ")}.`
      : "");
}

/**
 * La política de pagos, como HECHO. Sin ella el revisor no puede verificar
 * «en efectivo sí hay un descuento, que se confirma en el local» y lo borra
 * (o lo niega al reescribir); la misma razón que el origen de las marcas.
 */
export function hechoDePagos(): string {
  const pagos = politicaDePagos();
  // Sin formas de pago confirmadas en la política, el revisor no recibe
  // ninguna como hecho: lo que no está, lo tacha — que es lo correcto.
  if (!pagos) {
    return "Formas de pago: NO están confirmadas para este negocio. Un borrador que prometa tarjeta, cuotas, "
      + "diferido, descuento por efectivo o transferencia es **hecho_comercial_inventado**: corrígelo diciendo que "
      + "las formas de pago se las confirma un asesor.";
  }
  const base = `Formas de pago (política del negocio, el bot PUEDE afirmarlo y no debe mandarlo al asesor): ${pagos} `;
  if (hayDescuentoEnEfectivo()) {
    return base
      + "Que en efectivo hay un descuento es CIERTO: NO lo borres, NO digas que el precio es el mismo en efectivo ni que no hay descuento, "
      + "y NO agregues una cifra (el monto lo confirman en el local).";
  }
  if (hayPrecioIgualConCualquierPago()) {
    return base
      + "En efectivo, con tarjeta o por transferencia es el MISMO precio: decir que pagando en efectivo hay un descuento aparte "
      + "(o que «se lo confirman en el local») es **hecho_comercial_inventado** y se corrige con esta política.";
  }
  return `${base}No hay descuento por efectivo ni cuotas fuera de lo dicho: NO los prometas.`;
}

export interface HuellaHerramienta {
  herramienta: string;
  argumentos: string;
  resultado: string;
}

/** El contexto que ve el revisor, armado con los mismos datos que usa el bot. */
export interface OpcionesRevision {
  /**
   * `respuesta` es el turno normal; `seguimiento` es el mensaje automático que
   * sale tras el silencio del cliente y que hasta el 26-ago no se revisaba.
   */
  tipo?: "respuesta" | "seguimiento";
  /**
   * Solo cuando el borrador dice que avisó al asesor: si ese aviso quedó
   * registrado en este turno (familia 2-E). Ver domain/avisoAlAsesor.ts.
   */
  avisoRegistrado?: boolean;
  /**
   * La oferta que la puerta de este turno declaró (`ContextoDeSalida.ofertaDelTurno`).
   * Con `sinElegir`, el revisor sabe que el cliente contestó el menú sin elegir
   * sin tener que leer la huella de la herramienta.
   */
  ofertaDelTurno?: OfertaDeCotizar | null;
  /**
   * El candado de la medida del agente (`ctx.medidaSinConfirmar`). Cuando la
   * puerta lo trae, ESE es el hecho «MEDIDA NO CONFIRMADA»: sin él, el revisor
   * solo lo veía con un vehículo registrado y aprobó «La cotización se bloqueó
   * porque el sistema pide…» (simulador Competimotor 18-nov, CM26).
   */
  medidaSinConfirmar?: boolean;
}

type RespuestaOpenAI = OpenAI.Chat.Completions.ChatCompletion;

/** Inyección mínima para poder probar un timeout real sin esperar 15 segundos. */
export interface DependenciasGuardian {
  timeoutMs?: number;
  completar?: () => Promise<RespuestaOpenAI>;
}

async function conTiempoMaximo<T>(promesa: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promesa,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Guardián sin respuesta en ${timeoutMs} ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function registrarFalloAbierto(input: {
  conversation: { id: number; current_cycle: number };
  borrador: string;
  model: string;
  latencyMs: number;
  timeoutMs: number;
  error: unknown;
}): Promise<void> {
  const mensaje = input.error instanceof Error ? input.error.message : String(input.error);
  const fueTimeout = /sin respuesta|timeout|timed out/i.test(mensaje);
  const detalle = fueTimeout
    ? `Mensaje enviado sin revisión: el guardián agotó el tiempo máximo de ${input.timeoutMs} ms.`
    : `Mensaje enviado sin revisión: el guardián falló (${mensaje.slice(0, 180)}).`;
  const hallazgos = [{ categoria: "otro", severidad: "alta", detalle }] as const;

  // 27-ago-2026: 31/496 mensajes fallaron abierto y no dejaron ni fila ni
  // alerta. Las dos escrituras son independientes: si una falla, la otra puede
  // conservar el rastro. Ninguna puede bloquear el mensaje al cliente.
  await Promise.allSettled([
    sql`
      insert into guardian_reviews (
        conversation_id, cycle, model, verdict, findings, original_text,
        corrected_text, latency_ms
      ) values (
        ${input.conversation.id}, ${input.conversation.current_cycle}, ${input.model},
        'sin_revision', ${sql.json(hallazgos as never)}, ${input.borrador}, null,
        ${input.latencyMs}
      )
    `,
    createBotAlert({
      conversationId: input.conversation.id,
      cycle: input.conversation.current_cycle,
      type: "guardian_sin_revision",
      priority: "high",
      summary: "Un mensaje salió sin revisar por el Ángel Guardián",
      exactReason: `${detalle} El borrador que salió fue: «${input.borrador.slice(0, 220)}».`,
      suggestedAction:
        "Revisa este turno: el bot siguió contestando, pero la segunda línea de defensa no estuvo disponible.",
      dedupeKey: `guardian_sin_revision:${input.conversation.id}:${input.conversation.current_cycle}`,
    }),
  ]);
}

/**
 * EL CATÁLOGO DE HOY, PARA LAS MEDIDAS DE ESTA CONVERSACIÓN.
 *
 * Sin esto el guardián era ciego a los precios: la conv 11070 (27-ago) afirmó
 * «KENDA KR628 a $144.44 c/u con IVA» y el revisor escribió, con razón, «no
 * hay cotización vigente ni datos duros de precios para verificarlo … se
 * reporta y se aprueba». La cifra era del turno ANTERIOR del propio bot; el
 * revisor no tenía contra qué compararla. Manuel: «no quiero ni una falla más
 * de catálogo — las reglas están ahí y hay acceso a Interbot y Contífico».
 *
 * Los precios son EXACTAMENTE los que imprimen las herramientas: el catálogo
 * en memoria ya lleva el Interbot aplicado (`applyInterbotPrices` pisa
 * `minimumPriceWithTax` con el precio de hoy, promo incluida), así que esta
 * lista y la pieza de opciones salen de la misma celda. Falla en silencio a
 * propósito: un guardián sin catálogo revisa como antes, no revienta el turno.
 */
async function catalogoParaElGuardian(
  pedidas: readonly string[], cantidadDelClienteDicha: number | null = null, dicho: readonly (string | null)[] = [],
): Promise<string[]> {
  if (!pedidas.length) return [];
  try {
    await ensureCatalogReady();
    const filas: string[] = [];
    for (const medida of pedidas.slice(0, 3)) {
      const size = parseTireSize(medida);
      // `dicho`: la marca que nombró abre la lista de pedido igual que en las
      // herramientas; sin eso el revisor tacha una llanta que el bot sí puede vender.
      const deLaEtiqueta = size ? [] : searchByLabel(medidaCanonica(medida) ?? medida, { dicho });
      const encontrados = size ? searchBySize(size, { dicho }) : deLaEtiqueta.length ? deLaEtiqueta : searchByText(medida, 12);
      const vendibles = new Set(
        opcionesQueAlcanzan(encontrados, JUEGO_COMPLETO).map((p) => p.code),
      );
      // Las 12 cubren la medida entera (hoy ninguna pasa de 10 productos): con
      // el corte viejo de 8, justo las filas que le daban la razón al cliente
      // podían quedar fuera y el revisor «confirmaba» un no-hay con la lista
      // incompleta (1-sep, conv 13645).
      for (const p of encontrados.slice(0, 12)) {
        const estado = !vendibles.has(p.code)
          ? ` (NO VENDIBLE para el juego de ${JUEGO_COMPLETO}: no se ofrece)`
          : p.stock < JUEGO_COMPLETO && nombraElStockAlCliente()
            ? ` (STOCK CORTO para el juego de ${JUEGO_COMPLETO}: no ofrecer ${p.stock} unidades sueltas; el resto lo confirma el asesor)`
            : "";
        // El tipo (A/T, H/T…) viene de la base del cliente, no de Contífico.
        // Sin él, el revisor no puede juzgar un «no hay A/T»: el 1-sep tenía
        // la KR28 con 89 unidades en la lista y no sabía que era A/T.
        const tipo = tipoDeProducto(p.code, p.design, p.name);
        // Black Friday: el precio de la fila es el de catálogo (−25 %), NO lo que
        // paga el cliente. Si la marca entra en la promo, la fila lo dice y trae
        // la cuenta del juego — sin eso el revisor copiaba este «c/u» como si
        // fuera el precio (auditoría 9-nov, convs 39615 y 40082).
        // La cuenta se hace con la cantidad del CLIENTE (la ficha, o lo que dijo si la ficha
        // está vacía); sin dato, con el juego. Con 3 o 5 llantas la promo no aplica y la fila lo dice.
        const n = cantidadParaLaCuenta(cantidadDelClienteDicha, JUEGO_COMPLETO);
        const enPromo = segundaLlantaDe(politica.promocionDeTemporada, p.brand, n,
          { hoyConIva: p.minimumPriceWithTax, listaConIva: p.customerPriceWithTax });
        const precio = enPromo
          ? `hoy $${p.minimumPriceWithTax.toFixed(2)} c/u con IVA (es el precio por llanta con 1, 3 o 5 llantas); con ${n} llantas rige Black Friday y NO existe un precio por llanta — el juego de ${n} es ${cuentaConRotulo(n, enPromo)}`
          : marcaConSegundaLlanta(politica.promocionDeTemporada, p.brand)
            ? `hoy $${p.minimumPriceWithTax.toFixed(2)} c/u con IVA — para ${n} llantas Black Friday NO aplica: este ES el precio`
            : `hoy $${p.minimumPriceWithTax.toFixed(2)} c/u con IVA${
              // El de lista también es un hecho (25-nov): «¿contra qué precio es el 25 %?» se
              // contestaba «no lo tengo» y el revisor tachaba el $80,90 por inventado.
              !p.promocionDePrecio && p.customerPriceWithTax > p.minimumPriceWithTax + 0.005
                ? ` (precio de lista $${p.customerPriceWithTax.toFixed(2)}; la diferencia es el descuento de siempre: decirlo NO es error)`
                : ""}`;
        // Precio especial por código (Black Friday de Competimotor, 20-nov): el
        // de hoy ya es el de la promo; el tachado es el de siempre. Y si el
        // negocio cotiza con tarjeta, el precio en efectivo o transferencia
        // (Precio C, nunca más caro que el de hoy) también es real y se puede decir.
        const especial = (p.promocionDePrecio
          ? ` (${nombreConVigencia(p.promocionDePrecio)}${p.promocionDePrecio.detalle ? `, ${p.promocionDePrecio.detalle}` : ""}; antes $${p.customerPriceWithTax.toFixed(2)}: decir «${p.promocionDePrecio.nombre}», el precio de antes tachado o el ahorro NO es error)`
          : "")
          // Promociones del panel (24-nov): por cantidad (la cotización la
          // aplica según cuántas lleve) y regalos. Lo que el revisor no ve en
          // los hechos lo tacha, así que van la regla y cada cifra.
          + (p.promocionPorCantidad ? ` (${hechoDePromocionPorCantidad(p.promocionPorCantidad, p.minimumPriceWithTax)})` : "")
          + (p.regalosDePromocion?.length
            ? ` (${p.regalosDePromocion.map((r) => `${nombreConVigencia(r)}: ${r.texto}`).join("; ")} — es real: decirlo NO es error)`
            : "");
        const efectivo = politica.precioDeCotizacion === "tarjeta" && p.preciosPorPago
          ? ` · con tarjeta de crédito $${p.minimumPriceWithTax.toFixed(2)}; en efectivo o transferencia $${Math.min(p.preciosPorPago.efectivoConIva, p.minimumPriceWithTax).toFixed(2)} c/u`
          : "";
        filas.push(
          `· ${p.brand} ${p.design} ${p.sizeLabel} ${tipo ? `[${tipo}]` : "[tipo sin clasificar]"} — ${precio}${especial}${efectivo} · ` +
          `stock hoy: ${p.stock}${estado}`,
        );
      }
      if (!encontrados.length) filas.push(`· en ${medida} el catálogo no tiene NINGUNA llanta hoy`);
    }
    if (!filas.length) return [];
    return [
      "== CATÁLOGO DE HOY (fuente determinística: Contífico + precios Interbot. Es el precio de catálogo con el descuento de siempre; NO es lo que paga el cliente en las filas que dicen «SIN Black Friday»: ahí vale la cuenta de la fila) ==",
      ...filas,
    ];
  } catch {
    return [];
  }
}

export async function armarContexto(
  conversationId: number,
  cycle: number,
  borrador: string,
  huella: readonly HuellaHerramienta[] = [],
  opciones: OpcionesRevision = {},
): Promise<string> {
  // SOLO el ciclo vigente. Sin este filtro el revisor leía ciclos cerrados y
  // «corregía» con datos rancios: en el ciclo 5 de la conv 3 (26-ago) vio el
  // «al de quito sur / mañana» del ciclo 4 y reescribió la pregunta de visita
  // nueva —con sus dos links— por un «Como ya me indicó, puede pasar mañana
  // por Quito Sur» que el cliente jamás dijo en este ciclo.
  const mensajes = await sql<FilaMensaje[]>`
    select direction, author_kind, content from messages
    where conversation_id=${conversationId} and cycle=${cycle} ${soloLoDelTurno()}
    order by created_at desc limit ${MENSAJES_DE_CONTEXTO}
  `;
  const [hechos] = await sql<{
    tire_size: string | null; vehicle: string | null; selected_quantity: number | null;
    nearest_store: string | null; customer_commitment: string | null; visit_date: Date | null;
    visit_time_label: string | null;
  }[]>`
    select tire_size, vehicle, selected_quantity, nearest_store, customer_commitment, visit_date,
      visit_time_label
    from conversations where id=${conversationId}
  `;
  const [cotizacion] = await sql<CotizacionVigente[]>`
    select quote_number, total, created_at, items from quotes
    where conversation_id=${conversationId} and cycle=${cycle}
    order by created_at desc limit 1
  `;
  const faltante = faltanteDeCotizacion(
    cotizacion
      ? { quote_number: cotizacion.quote_number, total: cotizacion.total, items: cotizacion.items }
      : null,
  );
  // La MISMA cuenta que hace el candado de la cotización, y por eso sale de la
  // misma función: el 26-ago (conv 4732) el candado miraba todo el ciclo y el
  // revisor solo los 16 mensajes recientes, y esa diferencia fue justo la
  // grieta por la que se firmó una medida vieja.
  const pedidas = await medidasDelPedido(conversationId, cycle);
  const fichaAnterior = textoDeLaFicha(await leerFichaDelCicloAnterior(conversationId).catch(() => null));
  // Los beneficios son datos duros, no adorno: sin ellos el revisor no puede
  // distinguir «mantenimiento gratuito cada 10.000 km» (que Depot sí da y está
  // en la tabla) de una cifra inventada por el redactor. Sin esta sección, el
  // guardián marcaba las dos igual.
  //
  // Van las DOS fuentes. La tabla `benefits` es lo que se imprime en la pieza;
  // `servicios_incluidos` de conocimiento-marcas.json (entregado por el negocio
  // el 13-ago) es lo que el bot ofrece hablando — la rotación cada 10.000 km
  // solo vive ahí. Con una sola de las dos, el guardián corregiría promesas
  // ciertas, que es peor que no revisarlas: enseña al bot a callar algo real.
  // La promoción vigente (25 % o 3x4) también: el hecho del ahorro la nombra
  // igual que la pieza, o el revisor tacha «3x4» por no verlo en los hechos.
  const [beneficios, storeHours, piezas] = await Promise.all([
    getActiveBenefits().catch(() => []),
    getStoreHours(),
    getPiecesConfig(),
  ]);
  const servicios = (() => {
    try {
      return respaldoCompleto().serviciosIncluidos;
    } catch {
      return [] as string[];
    }
  })();
  const respaldados = [...beneficios.map((b) => b.text), ...servicios];
  // La cantidad que dijo el CLIENTE (ficha, o lo último que dijo si la ficha está vacía).
  // Solo mientras corre la promo: fuera de ella (diciembre, Mundillantas) no se gasta la consulta.
  const cantidadCliente = promocionVigente(politica.promocionDeTemporada)
    ? (await cantidadDelCliente(conversationId)).cantidad
    : null;
  const catalogoHoy = await catalogoParaElGuardian(
    pedidas, cantidadCliente, mensajes.filter((m) => m.direction === "inbound").map((m) => m.content),
  );

  // El rechazo de medida como HECHO, no como deducción. 31-ago (conv 3 c20):
  // el cliente escribió «ya no 185, ¿qué otras tiene?» y el revisor aprobó una
  // pieza con dos 185 — tenía el mensaje en su historial, pero nada en los
  // hechos ni en la rúbrica le decía que eso era un rechazo vigente. La misma
  // fuente determinística que usan las tools (`restriccionesDeLlanta`).
  const inboundVisita = await sql<{ content: string; metadata: unknown; created_at: Date }[]>`
    select content, metadata, created_at from messages
    where conversation_id=${conversationId} and cycle=${cycle} and direction='inbound' ${soloLoDelTurno()}
    order by created_at desc limit 12
  `;
  const entrantesDeLaVisita = mensajesDeLaVisitaActual(inboundVisita).map((m) => m.content);
  // Del hecho `medida_escrita` de cada entrante (familia 3, 19-oct): el mismo
  // que leen el agente y los candados, para que el revisor vea «255 / 45 R.20».
  const medidasDelClienteEnLaVisita = [
    ...new Set(mensajesDeLaVisitaActual(inboundVisita).flatMap((m) => medidasDelMensaje(m))),
  ];
  const disputa = await medidaEnDisputaDelPedido(conversationId, cycle);
  const compraADistancia = comproADistanciaSegunLoDicho(inboundVisita.map((m) => m.content));
  const hechoRestricciones = hechosDeRestricciones(
    restriccionesDeLlanta(mensajesDeLaVisitaActual(inboundVisita).map((m) => m.content).reverse()),
  );

  // ¿La última lámina del ciclo trae VARIAS medidas? La pieza pudo salir en un
  // turno anterior, así que no está en la huella de este: se lee de la misma
  // fuente que `cotizarLoElegido`, los códigos que la pieza guardó.
  const [ultimaPieza] = await sql<{ metadata: { codes?: unknown[]; escalones?: unknown; cantidad?: unknown } | null }[]>`
    select metadata from messages
    where conversation_id=${conversationId} and cycle=${cycle}
      and metadata->>'piece'='options'
    order by created_at desc limit 1
  `;
  const medidasEnPantalla = new Set(
    (Array.isArray(ultimaPieza?.metadata?.codes) ? ultimaPieza.metadata.codes.map(String) : [])
      .map((codigo) => findByCode(codigo)?.sizeLabel)
      .filter((medida): medida is string => Boolean(medida)),
  );
  const variasMedidasEnPantalla = medidasEnPantalla.size > 1;
  // Los precios y totales de la lista escrita que salió con la lámina. Sin este
  // hecho el revisor no los encuentra en ninguna cotización y los borra.
  // En el turno normal, la que el cliente VIO. En un seguimiento, la VIGENTE
  // (precio y promo de hoy): la misma que escribió la plantilla, para que el
  // revisor no dé por bueno un número viejo como «dato duro» (familia 2a).
  const vigente = opciones.tipo === "seguimiento" ? listaVigenteDeLaPieza(ultimaPieza?.metadata) : null;
  const listaEnPantalla = opciones.tipo === "seguimiento"
    ? (vigente?.lista ? { lista: vigente.lista, cantidad: vigente.cantidad } : null)
    : listaDeLaPieza(ultimaPieza?.metadata);

  // Los dos últimos turnos, sueltos: son la materia prima de los hechos de
  // despedida y de oferta aceptada. `mensajes` viene del más nuevo al más viejo.
  const ultimoDelCliente = mensajes.find((m) => m.direction === "inbound")?.content ?? "";
  // Sprint 4: el cliente pidió tiempo (solo con `politica.seguimientos`, Competimotor).
  const clientePidioTiempo = Boolean(politica.seguimientos?.respetarPlazoDelCliente) && pidioTiempo(ultimoDelCliente);
  // Sprint 3 (9-dic): la llanta que nombra el seguimiento y por qué (cotizada,
  // elegida, recomendada), de hechos. Sin esto el revisor «corregía» la elegida
  // por la recomendada de la lámina, o al revés.
  const hechoDeLaLlanta = opciones.tipo === "seguimiento" && politica.seguimientos
    ? await hechoDeLaLlantaDelSeguimiento(conversationId, cycle).catch(() => null)
    : null;
  // ¿Puede pasar por el local? La misma fuente que `sin_visita_si_no_puede_venir`
  // (auditoría 9-nov, 40082 y 39845): sin este hecho el revisor le agregaba el
  // día, el local y los mapas a quien está en Pedernales o en el Oriente, el
  // candado del final los quitaba y el turno quedaba vacío.
  const fueraDeCobertura = (await porQueNoPasaPorElLocal(conversationId, cycle, ultimoDelCliente)
    .catch(() => null)) === "fuera_de_cobertura";
  const ultimoDelBot =
    mensajes.find((m) => m.direction !== "inbound" && m.author_kind === "bot")?.content ?? null;

  // Todas las filas del último turno del bot (la pieza y su cierre salen aparte).
  const turnoDelBot = ultimoTurnoDelBot(
    [...mensajes].reverse().map((m) => ({
      role: m.direction === "inbound" ? "user" : m.author_kind === "bot" ? "assistant" : "asesor",
      content: m.content,
    })),
  );

  // ¿El cliente contestó un menú de cotizar sin elegir? (auditoría 19-oct,
  // familia 2). Mismo lector que el agente y que `cotizarLoElegido`.
  // Del HECHO guardado al enviar la oferta (regla del 20-oct); el texto, solo respaldo.
  const ofertaLeida = await leerOfertaVigente(conversationId, cycle, { hastaElUltimoDelCliente: true });
  const opcionesDelMenuAbierto = ofertaLeida.fuente === "hecho"
    ? menuAbiertoSegunHecho(ofertaLeida)
    : menuDeCotizarAbierto(
      [...mensajes].reverse().map((m) => ({
        role: m.direction === "inbound" ? "user" : m.author_kind === "bot" ? "assistant" : "asesor",
        content: m.content,
      })),
    );
  const nombreOfrecido = ofertaLeida.oferta?.codigo ? findByCode(ofertaLeida.oferta.codigo) : undefined;
  const hechoDeLaOferta = hechoDeOfertaVigente(
    ofertaLeida, nombreOfrecido ? `${nombreOfrecido.brand ?? ""} ${nombreOfrecido.design ?? ""}`.trim() : null,
  );
  const clienteAceptoLaOferta = ofertaLeida.fuente === "hecho"
    ? ofertaLeida.turnosAtras === 0 && aceptaLaOferta(ofertaLeida, ultimoDelCliente)
    : null;
  const menuSinElegir = opcionesDelMenuAbierto >= 2
    && (soloAcuseOCantidad(ultimoDelCliente) || Boolean(opciones.ofertaDelTurno?.sinElegir));

  const historial = [...mensajes].reverse().map((m) => {
    const quien = m.direction === "inbound" ? "CLIENTE" : m.author_kind === "bot" ? "BOT" : "ASESOR";
    return `${quien}: ${(m.content ?? "").slice(0, 380)}`;
  }).join("\n");

  const anuncio = await anuncioDeLaConversacion(conversationId).catch(() => null);
  const anunciosVigentes = await getAnunciosVigentes().catch(() => []);
  const item = cotizacion?.items?.[0];
  const ahorro = ahorroDeLaCotizacion(cotizacion?.items ?? null);
  // F-06 caso 4: la pregunta directa (fotos, forma de pago sin definir, marca
  // que no está en la lámina) es un HECHO para que `ignora-pregunta` tenga con
  // qué juzgar. Vacío con Depot. Ver domain/preguntaDirecta.ts.
  // La ráfaga entera del cliente (sus mensajes desde lo último del bot): «Maxiis
  // 195/50/15» + «Estan en promoción? También» (884) es UN turno.
  const rachaDelCliente: string[] = [];
  // Las piezas de ESTE turno (la lámina sale antes que el texto) se saltan.
  let k = 0;
  while (k < mensajes.length && mensajes[k].direction !== "inbound") k++;
  for (; k < mensajes.length && mensajes[k].direction === "inbound"; k++) rachaDelCliente.push(mensajes[k].content ?? "");
  const turnoDelCliente = rachaDelCliente.reverse().join("\n") || ultimoDelCliente;
  const marcaPedida = marcaQueNombro(turnoDelCliente);
  const laminaDelTurno = codigosMostrados(huella).map((c: string) => findByCode(c)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  const marcaPedidaSinStock = marcaPedida && laminaDelTurno.length
    && !laminaDelTurno.some((p) => esLaMismaMarca(p.brand, marcaPedida))
    ? marcaPedida.toUpperCase() : null;
  const [laminaDelCiclo] = await sql<{ codes: unknown }[]>`
    select metadata->'codes' as codes from messages
    where conversation_id=${conversationId} and cycle=${cycle} and metadata->>'piece'='options'
    order by created_at desc, id desc limit 1
  `.catch(() => []);
  const opcionesEnLaLamina = (Array.isArray(laminaDelCiclo?.codes) ? laminaDelCiclo.codes.map(String) : [])
    .map((c) => findByCode(c)).filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => `${p.brand ?? ""} ${p.design ?? ""} ${p.sizeLabel ?? ""}`.trim());
  const hechosDeLaPregunta = hechosDePreguntaDirecta(turnoDelCliente, {
    marcaPedidaSinStock, opcionesEnLaLamina, fotoDelProducto: fotoEnLaHuella(huella),
  });
  const deSuPregunta = await loQuePreguntaElCliente(conversationId, cycle, turnoDelCliente).catch(() => null);
  const pedidoDeVarias = await hechoDelPedidoVigente(conversationId, cycle, turnoDelCliente).catch(() => null);
  return [
    "== HECHOS REGISTRADOS ==",
    ...hechosDeLaPregunta,
    // Los mismos hechos que tuvo el vendedor: sin ellos el revisor borra el dato.
    ...(deSuPregunta?.hechos ?? []),
    pedidoDeVarias,
    `El bot se presenta como ${FIRMA_DE_PRESENTACION.replace(/^Soy /, "")}: es su nombre oficial (decisión del negocio, 14-sep), no un dato inventado. Si el cliente pregunta si habla con un bot o una persona, el borrador NO puede negar que es un asistente virtual.`,
    `Medidas que el cliente pidió: ${pedidas.length ? pedidas.join(", ") : "(ninguna todavía)"}`,
    // HECHO DURO (familia 1-B, 22-24 sep): qué es una equivalente. Sin él, el
    // revisor aprobó «le entra la 215/60R17» por una 235/60R17 y reescribió
    // «equivalentes de su aro» sobre una 165/65R13 para quien pidió aro 14.
    // Un candado posterior (`sin_equivalencias_falsas`) cambia cualquier otra.
    // Las equivalentes que la herramienta devolvió este turno son HECHOS: sin
    // esto el revisor no podía nombrarlas y su corrección se podaba (V3a).
    hechoDeEquivalentesDevueltos(huella),
    // LO QUE PIDIÓ ADEMÁS DE LA MEDIDA (auditoría 19-oct, 26218 y 22492): con
    // la regla de medida sola el revisor reescribió «no son equivalentes» por
    // «equivalentes que sí le entran» sobre llantas que no llevan su Extra Load.
    hechoDeRequisitosDelCliente(mensajes.filter((m) => m.direction === "inbound").map((m) => m.content).reverse()),
    `EQUIVALENCIA (regla del taller, no se negocia): una medida distinta de la del cliente solo es «equivalente», «le entra» o «de su aro» si es del MISMO aro, su diámetro exterior está dentro del 3 % y su ancho a no más de ${negocio.anchoMaximoEquivalenteMm ?? 20} mm. Ofrecer como equivalente una que no cumple es **medida_incorrecta** ALTA, y tu corrección tampoco la llama así. Si el cliente pidió «más ancha» o «más alta», la que se le ofrece tiene que ir para ese lado.`,
    hechos?.vehicle ? `Vehículo: ${hechos.vehicle}` : null,
    // El anuncio y la clase de vehículo son HECHOS: sin ellos el revisor aprobó
    // llantas de sedán para una «camioneta 4x4» (convs 20211 y 20209, 14-sep).
    // Un anuncio que solo trae el id (sin título ni texto) no dice nada del
    // producto: no se le pone una línea vacía al revisor.
    anuncio && (anuncio.titulo || anuncio.texto) ? `Anuncio por el que llegó: «${[anuncio.titulo, anuncio.texto].filter(Boolean).join(" — ")}»` : null,
    // Lo que el negocio cargó en Ajustes: sin esto el revisor tacha «la Kenda del anuncio».
    hechoDeAnunciosActivos(anunciosVigentes, anuncio),
    // ...salvo que el cliente haya ESCRITO su medida (conv 12625, 22-sep): con
    // «195/55R16» escrita dos veces, este hecho —sacado del anuncio— hizo que
    // el revisor le dijera cuatro veces «usted llegó por llanta de camioneta y
    // esa medida es de auto… envíeme una foto». Ver domain/medidaDelCliente.
    hechoDeCamionetaVigente(
      [hechos?.vehicle, anuncio?.titulo, anuncio?.texto],
      [...mensajes.filter((m) => m.direction === "inbound").map((m) => m.content), ...entrantesDeLaVisita],
    )
      ? "EL CLIENTE BUSCA LLANTA DE CAMIONETA / SUV / 4x4 (lo dijo él o lo dice el anuncio). Un borrador que le ofrezca llantas de auto de perfil bajo (series 40, 45, 50 o 55 en ancho menor a 225) es **medida_incorrecta** de severidad ALTA: la corrección quita esas opciones y pide la medida del costado o la foto."
      : null,
    // HECHO DURO (familia del 21-sep-2026): el USO que declaró el cliente fija
    // qué TIPOS pueden estar en el menú. Sin este hecho la regla 21 («el tipo
    // no se esconde») empuja al revisor a AGREGAR la M/T que el menú dejó fuera
    // a propósito para quien pidió ciudad. Misma función que las herramientas.
    (() => {
      const uso = usoDeLosTextos(mensajes.filter((m) => m.direction === "inbound").map((m) => m.content));
      const tipos = tiposCompatibles(uso);
      return uso && tipos
        ? `USO DECLARADO POR EL CLIENTE: ${uso}. Los tipos que le sirven son ${tipos.join(", ")}. La regla 21 obliga a nombrar un tipo que el cliente PIDIÓ, no a agregar los que su uso descarta: la corrección NO agrega ni recomienda otro tipo (una M/T para ciudad, una H/T para lodo). Un borrador que le ofrezca o recomiende un tipo fuera de esa lista es de severidad ALTA (categoría **otro**) y la corrección lo cambia por uno de esos tipos que esté en el CATÁLOGO DE HOY.`
        : null;
    })(),
    // Si el menú tuvo que salirse del uso porque no había suficientes de ese
    // tipo, la herramienta lo AVISÓ (`aviso_tipo`): ese aviso es verdad y se queda.
    huella.some((h) => h.resultado.includes('"aviso_tipo"'))
      ? "AVISO DE TIPO VIGENTE: este turno la herramienta reportó `aviso_tipo` — no había suficientes llantas del tipo que le sirve a su uso y el menú se completó con otro tipo. Es un hecho: el borrador DEBE decirlo en una línea, y quitárselo es error ALTO (categoría **otro**). La corrección no lo borra ni presenta esas llantas como el tipo ideal."
      : null,
    // Lo mismo con el aviso de «medidas distintas» (auditoría 9-nov, 39897 y
    // 39787): la lámina mezcla medidas del mismo aro y la herramienta lo avisó.
    // El mini lo borraba como `cotizacion_sin_medida` o le quitaba las medidas.
    huella.some((h) => h.resultado.includes('"aviso_medidas":true'))
      ? "AVISO DE MEDIDAS VIGENTE: este turno la herramienta reportó `aviso_medidas` — las opciones en pantalla son de MEDIDAS DISTINTAS del mismo aro y el borrador lo avisa con «⚠️ Ojo: estas opciones son de *medidas distintas* del mismo aro (…) — cada tarjeta lleva la suya.». Es verdad de la herramienta: quitarlo, o quitarle la lista de medidas, es error ALTO, y la regla 22 no lo anula (avisar que cada tarjeta lleva su medida NO es cotizar sin medida). Esa frase se conserva tal cual."
      : null,
    // HECHO DURO (familia 2-H, 28-sep): la medida que él escribió es SUYA. Sin
    // este hecho el revisor la cuestionaba por el vehículo o el anuncio y
    // pedía la foto del costado a quien ya la había escrito.
    medidasDelClienteEnLaVisita.length && !disputa
      ? `MEDIDA ESCRITA POR EL CLIENTE: ${medidasDelClienteEnLaVisita.join(", ")}. Es dato suyo: PROHIBIDO decir que no corresponde a su vehículo, que «es de auto», o volver a pedirle la medida o una foto del costado. Si en esa medida no hay stock, se dice y se ofrecen equivalentes que calcen; eso no es pedirle nada.`
      : null,
    disputa
      ? `DOS MEDIDAS DEL CLIENTE SIN RESOLVER: en la foto se lee ${disputa.foto} y después escribió ${disputa.escrita}. Preguntarle en una línea cuál es la de su llanta, nombrando las dos, es la pregunta legítima del turno (no es pregunta_de_mas ni re-pregunta). Cotizar cualquiera de las dos antes de su respuesta es **cotizacion_sin_medida** ALTA.`
      : null,
    // HECHO DURO para la regla 22 (1-sep, conv 13862): la medida salió del
    // vehículo o del aro, no del cliente. Misma función que el candado de
    // `generar_cotizacion` (domain/medidaConfirmada), sobre los mensajes del
    // cliente de este ciclo.
    (opciones.medidaSinConfirmar ?? (hechos?.vehicle
      && !clienteDioSuMedida(hechos.tire_size, [...sinMedidasAjenas(mensajes.filter((m) => m.direction === "inbound")).map((m) => m.content), ...entrantesDeLaVisita])
      && !aroDadoPorElCliente(mensajes.filter((m) => m.direction === "inbound").map((m) => m.content))))
      ? "MEDIDA NO CONFIRMADA POR EL CLIENTE: el cliente no escribió ninguna medida completa ni mandó foto en esta visita. Toda medida en juego la dedujo el bot. Opciones sí; cotización no; el cierre pide la medida (UNA vez, nombrando la medida que se le mostró). Contarle al cliente que «la cotización se bloqueó» o que «el sistema pide» algo es **otro** ALTA: es la trastienda."
      : null,
    // HECHO DURO (simulador, 12-sep): media medida en pulgadas. A «MT 30.5 r15»
    // el revisor, con la regla 21 («no se esconde»), agregó KR29 en 235/75R15
    // y en 33X12.5R15. Sin el ancho no hay medida que ofrecer.
    (() => {
      const incompleta = flotacionIncompleta(ultimoDelCliente);
      return incompleta
        ? `MEDIDA EN PULGADAS INCOMPLETA: el cliente escribió ${incompleta.diameter} R${incompleta.rim} y falta el ANCHO. La pregunta por el ancho es la legítima del turno y se conserva. PROHIBIDO ofrecer, nombrar o agregar medidas métricas (del tipo 235/75R15) u otra medida en pulgadas como si fuera la suya: la regla 21 no aplica mientras no dé el ancho.`
        : null;
    })(),
    // HECHO DURO para la regla 22, lado del aro (conv 3, 7-sep): «rin 14» es
    // dato del cliente; si elige una opción de la lámina, se cotiza con la
    // medida de esa opción. El revisor pedía «la medida exacta» sobre lo ya
    // elegido (11:32, hallazgo cotizacion_sin_medida sobre rin 15).
    (() => {
      const entrantes = mensajes.filter((m) => m.direction === "inbound").map((m) => m.content);
      const aro = aroDadoPorElCliente(entrantes);
      if (!aro || medidaConfirmadaPorCliente(hechos?.tire_size, entrantes)) return null;
      // ...PERO CON UN CARRO SOBRE LA MESA Y VARIAS MEDIDAS EN PANTALLA, SÍ.
      //
      // Conv 18684 (10-sep): «para un nissan Qashqai 2020 rin 17» → lámina con
      // 215/40R17, 215/45R17 y 205/45R17 → «Falken por favor el juego 4
      // llantas» → cotización de 215/40R17. La medida de fábrica de ese carro
      // es 225/60R17. Elegir «la Falken» con tres medidas en pantalla elige una
      // MARCA, no una medida, y el carro tiene una medida concreta que nadie
      // comprobó: ahí la ruta directa confirma la medida en una línea antes de
      // firmar, y esa pregunta NO es pregunta_de_mas.
      //
      // El hecho tiene que viajar hasta acá porque el revisor, con la regla 22
      // sola, deshacía la confirmación: se probó el 12-sep en el simulador y
      // convirtió «¿Su llanta dice 215/40R17?» en «Perfecto, le cotizo el juego
      // de 4 llantas FALKEN ZE310 que eligió» — una promesa sin cotización.
      const conCarro = Boolean(hechos?.vehicle) || entrantes.some((t) => mencionaVehiculo(t));
      return conCarro && variasMedidasEnPantalla
        ? `ARO DADO POR EL CLIENTE: rin ${aro}, PERO en pantalla hay VARIAS MEDIDAS de ese aro y el cliente dio un VEHÍCULO sin escribir su medida. Cada tarjeta lleva la suya «por confirmar». LA LISTA CON PRECIOS Y «¿Le cotizo la 1, la 2 o la 3?» (o el menú 1 Costo / 2 Equilibrio / 3 Premium, si salió ese) con la que cierra la pieza ES VÁLIDA Y SE CONSERVA: NO la reemplaces por la pregunta de la medida (Manuel, 27-sep, conv 3: el revisor borró el menú y el cliente se quedó sin cómo elegir). Lo que está PROHIBIDO es cotizar o afirmar que una medida de la lámina es la suya: cuando elija una opción, antes de cotizar se le pide leer la medida del costado («¿Qué medida dice en el costado de su llanta?»), y ESA pregunta —en el turno de la elección— es legítima y NO es pregunta_de_mas. PROHIBIDO proponerle una medida de la lámina como si fuera la suya: «¿Su llanta dice 215/40R17?» invita a decir que sí sin mirar, y ese carro quizá no usa esa medida (12-sep, Qashqai 2020).`
        : `ARO DADO POR EL CLIENTE: rin ${aro}. Las opciones mostradas son de ese aro y cada una lleva su medida en la lámina. Si elige una, se cotiza con la medida de esa opción: NO se le pide «la medida exacta» para cotizar lo que ya eligió.`;
    })(),
    cantidadValidaDeLaFicha(hechos?.selected_quantity) !== null ? `Cantidad elegida: ${cantidadValidaDeLaFicha(hechos?.selected_quantity)}` : null,
    // Calculado en código, para que el revisor no razone la paridad (solo mientras corre la promo).
    promocionVigente(politica.promocionDeTemporada) && politica.promocionDeTemporada?.segundaLlanta
      ? (() => {
          const n = cantidadParaLaCuenta(cantidadCliente, JUEGO_COMPLETO);
          const aplica = promoAplicaConLaCantidad(politica.promocionDeTemporada, n);
          const origen = cantidadCliente === null ? " (sin dato: se asume el juego)" : "";
          return `Cantidad del cliente para la promo: ${n}${origen} → la promo ${aplica ? "APLICA" : "NO aplica: el «c/u» de esa llanta ES el precio y se conserva"}`;
        })()
      : null,
    // Estas dos líneas se escriben SIEMPRE, también cuando están vacías. Es lo
    // que permite el hallazgo `estado_desincronizado`: sin un «(ninguno)»
    // explícito, el revisor no puede notar que el bot acaba de confirmar una
    // visita que el sistema no tiene anotada — que fue el fallo del 24-ago.
    `Local ya elegido: ${hechos?.nearest_store ?? "(ninguno)"}`,
    `Visita registrada: ${
      hechos?.visit_date
        ? `${hechos.visit_date.toLocaleDateString("es-EC", { timeZone: "America/Guayaquil", weekday: "long", day: "numeric", month: "long" }).replace(",", "")}${hechos.visit_time_label ? ` ${hechos.visit_time_label}` : ""}${
          // Sin saber qué día es hoy, el revisor leía «le esperamos hoy» del
          // día de la visita como una contradicción y lo cambiaba por la fecha
          // (simulador, 6145). Y «no alcanzó a pasar» recién vale al día
          // siguiente (domain/fechaDeVisita.ts).
          esElDiaDeLaVisita(hechos.visit_date, new Date())
            ? " — ES HOY: «le esperamos hoy» es correcto y todavía NO se dice que no alcanzó a pasar"
            : yaPasoElDiaDeLaVisita(hechos.visit_date, new Date()) ? " — ese día ya pasó" : ""
        }`
        : "(ninguna)"
    }`,
    `Compromiso de visita en palabras del cliente: ${hechos?.customer_commitment ?? "(ninguno)"}`,
    // LA FICHA DE LA COMPRA ANTERIOR (conv 469, 21-nov): el revisor solo lee
    // el ciclo vigente; sin este hecho, «pídale la medida» le parecía lo
    // correcto con un cliente que ya había comprado 4 llantas. Ver
    // domain/fichaDelCicloAnterior.ts.
    fichaAnterior,
    fichaAnterior && /Resultado: GANADA/.test(fichaAnterior)
      ? "CLIENTE QUE YA COMPRÓ (ficha de arriba): pedirle la medida, el aro o una foto de lo que ya compró, o volver a cotizarle esa compra, es **re-pregunta** ALTA. " +
        "Si pregunta por su pedido (si llegaron o se consiguieron las llantas, la entrega, la instalación, la factura), el turno correcto es avisarle que le pasa con el asesor: " +
        "eso NO es un mensaje mudo ni le falta un siguiente paso, y NO lo cambies por una pregunta de medida ni por una cotización."
      : null,
    // Quien compra a distancia no tiene día de visita pendiente (conv 21766):
    // el hecho de abajo le pedía al revisor AGREGAR «¿qué día puede pasar?»
    // a quien acababa de decir «lo compro x este medio… me envía».
    compraADistancia
      ? "COMPRA A DISTANCIA: el cliente decidió pagar por este medio y que le envíen las llantas. " +
        "Ya hay alerta para el asesor. PROHIBIDO preguntarle qué día pasa, a qué local va o mandarle mapas; " +
        "el bot no cobra ni confirma pagos: los datos de pago y el envío los coordina el asesor. " +
        "El cierre legítimo de su turno es «Un asesor le confirma pago y envío por acá.»: NO es un mensaje mudo " +
        "ni le falta un siguiente paso (regla 15), y NO lo cambies por la pregunta del local ni del día."
      : null,
    // «Cumbayá me queda lejos» (replay final del 10-nov, 39845 r3): el revisor no
    // le propone ese local; el candado `sin_el_local_que_le_queda_lejos` lo asegura.
    hechoDelLocalLejano(localesQueLeQuedanLejos(ultimoDelCliente)),
    fueraDeCobertura && !compraADistancia
      ? "CLIENTE FUERA DE COBERTURA (fuente determinística): dijo que está fuera de la ciudad de los locales o que no puede venir. " +
        "PROHIBIDO agregarle la pregunta del local, la del día o los mapas: esas piezas se quitan después de ti y el turno quedaría vacío. " +
        "Un borrador que no las trae NO es cierre_sin_pregunta_dia ni le falta un siguiente paso por eso."
      : null,
    // Sprint 4 (Competimotor, 1011 y 1273): quien acaba de pedir tiempo no
    // recibe la pregunta del día. Sin la política (Depot), nada cambia.
    clientePidioTiempo
      ? `EL CLIENTE PIDIÓ TIEMPO (fuente determinística): su último mensaje fue «${loQueDijoElCliente(ultimoDelCliente).slice(0, 140)}». ` +
        "Él retoma cuando pueda (no tiene la plata, está ocupado o avisa él). PROHIBIDO preguntarle el día, el local o «¿le agendo?», " +
        "y PROHIBIDO cerrar con «quedo pendiente de su mensaje» a secas: si hay cotización, recuérdele que queda guardada con su total. " +
        "Un borrador sin pregunta NO es cierre_sin_pregunta_dia."
      : null,
    !compraADistancia && !fueraDeCobertura && !clientePidioTiempo && visitaPendiente(hechos ?? {}) && !despedidaQueCorresponde(ultimoDelCliente)
      ? `DÍA DE VISITA PENDIENTE: el local ya es ${hechos?.nearest_store} pero el cliente NO registró qué día viene. ` +
        "«Gracias», «ok» o repetir el local NO cierran la visita: si el borrador no pregunta el día, corrígelo " +
        "agregando «¿Qué día cree que puede pasar por …?» en bloque aparte (---). PROHIBIDO cerrar con " +
        "«cuando tenga el día, me escribe» o «me avisa cuando sepa»."
      : null,
    // El rechazo de ancho, como hecho. Lo mira la regla 20.
    hechoRestricciones,
    `Horarios confirmados: ${formatStoreHours(storeHours)}`,
    // EL ORIGEN DE LAS MARCAS ES UN HECHO (auditoría 2-6 sep, conv 14822): el
    // cliente preguntó «de dónde es esa marca», la ficha dice que Kenda es
    // taiwanesa, la herramienta la consultó, y el revisor —que no la tenía
    // entre sus hechos— reescribió «se lo confirma el asesor». Lo que el
    // revisor no puede verificar, lo borra; así que viaja como hecho.
    hechoDeOrigenDeMarcas(),
    hechoDePagos(),
    hechoDelNegocio(),
    // Competimotor (21-nov-2026): «no hay» no existe con el cliente. Ver domain/sinNoHay.ts.
    politica.nuncaDecirNoHay ? REGLA_SIN_NO_HAY_GUARDIAN : null,
    // EL CONOCIMIENTO DE PRODUCTO (17-nov-2026): la MISMA función que arma el
    // hecho del vendedor. Sin él, el revisor borra «10 lonas», «unos 68.500 km»
    // o «la alineación va incluida» porque no puede verificarlos.
    conocimientoParaElTurno(ultimoDelCliente, mensajes.slice(0, 8).map((m) => m.content ?? "")),
    // LAS DIRECCIONES TAMBIÉN (corrida 3, simulador): a «¿qué parte del sur?»
    // el revisor escribió «en el sector de Guamaní» — inventado; el local está
    // en Galo Molina y Av. Alonso de Angulo. Un dato que el revisor no tiene lo
    // inventa igual que lo borra; así que viaja.
    `Locales y direcciones (ficha del negocio): ${business.stores.map((s) => `${s.name}: ${s.address}`).join(" · ")}. ` +
      "PROHIBIDO nombrar sectores, barrios o direcciones distintos; la ubicación se manda con los links de Maps.",
    // Stock único entre locales (Competimotor, F-01 26-nov): una llanta con 1 o 2
    // se ofrece y se cotiza, y el número no se le dice al cliente. Sin este hecho
    // el revisor leía «stock hoy: 2» y la regla del juego, y corregía en contra.
    stockCortoSeVende() ? REGLA_STOCK_CORTO_SE_VENDE : null,
    // SIN ESTA LÍNEA EL REVISOR ES CIEGO AL STOCK.
    //
    // El 26-ago (conv 11061) el guardián corrigió un borrador y en su
    // reescritura puso «la cotización vigente … 4 × KENDA KR203 … $262.60»
    // cuando había 3. Tenía el aviso del bot en su ventana de historial y no lo
    // repitió: para él las 4 unidades eran un hecho firme, porque los HECHOS se
    // lo decían así y su rúbrica no hablaba de disponibilidad. Ahora el
    // faltante es un hecho más. La REGLA que lo pedía salió de la rúbrica (la
    // hace `aviso_de_stock`), pero el HECHO se queda: sin él, el revisor no
    // reconoce el aviso que el candado pegó en un turno anterior y lo borra.
    faltante && alcanzaParaVender(faltante.stockHoy, faltante.cantidad)
      ? `STOCK CORTO: la cotización vigente es por ${faltante.cantidad} y hoy hay ${faltante.stockHoy} ` +
        `de ${faltante.etiqueta || faltante.codigo}. El resto lo confirma el asesor.`
      : null,
    // Y EL ESCALÓN DE ARRIBA: no es que falte una, es que casi no hay.
    //
    // 27-ago, conv 11720: 215/50R17 con UNA unidad, cotización firmada por 4 a
    // $423.52. El guardián la aprobó sin un hallazgo, y con razón: su única
    // regla de stock (la 10) le pedía que EXIGIERA EL AVISO, y el aviso estaba.
    // Nada le decía que a esa distancia el aviso ya no alcanza. Ahora la
    // distancia es un hecho, con su nombre.
    faltante && !alcanzaParaVender(faltante.stockHoy, faltante.cantidad)
      ? `STOCK NO ALCANZA: la cotización vigente es por ${faltante.cantidad} y hoy hay ${faltante.stockHoy} ` +
        `de ${faltante.etiqueta || faltante.codigo} — menos de la mitad de lo pedido. Esto NO es un desfase ` +
        "de inventario: es que no hay. Avisar no basta; esa cantidad no se debió firmar."
      : null,
    // El cliente se despidió en ESTE turno. La regla que lo atendía vive ahora
    // solo en INSTRUCCIONES_SEGUIMIENTO —en respuesta y retomada lo hace el
    // candado `despedida_de_venta_perdida`, que reemplaza el texto entero—,
    // pero el HECHO se queda en las tres puertas: el revisor tiene que saber
    // que la venta está cerrada para no agregarle nada comercial.
    despedidaQueCorresponde(ultimoDelCliente)
      ? `EL CLIENTE SE DESPIDIÓ: su último mensaje fue «${ultimoDelCliente.slice(0, 120)}». ` +
        "La venta está cerrada. No se le insiste con nada."
      : null,
    menuSinElegir
      ? `${hechoDeMenuSinElegir(ultimoDelCliente, opcionesDelMenuAbierto)} Esa pregunta es la legítima del turno: NO es pregunta_de_mas ni re-pregunta, se conserva TAL CUAL y NO se cambia por «¿Se la cotizo?» ni por la pregunta del local. Un borrador que anuncie o adjunte una cotización es **cotizacion_sin_eleccion** (alta).`
      : null,
    hechoDeLaOferta,
    !menuSinElegir && (clienteAceptoLaOferta ?? ofertaDeCotizarAceptada(ultimoDelBot, ultimoDelCliente, turnoDelBot))
      ? `EL CLIENTE YA ACEPTÓ: el bot le ofreció la cotización y él contestó «${ultimoDelCliente.slice(0, 60)}». ` +
        "Eso es un sí. Lo que corresponde es la cotización, no volver a ofrecerla."
      : null,
    // La cotización vigente puede ser de OTRA medida que la que el cliente está
    // comprando (conv 4732: se firmó una 265/65R17 a quien compraba 235/70R15).
    // Sin esta línea el revisor tiene que deducirlo cruzando dos datos sueltos,
    // y lo que hizo en vivo fue corregir el texto y dejar que el bot prometiera
    // una cotización que nadie iba a mandar.
    cotizacion && item?.sizeLabel && pedidas.length && !(cotizacion.items ?? []).some((i) => medidaEstaPedida(i.sizeLabel, pedidas))
      ? `COTIZACIÓN DESALINEADA: la cotización vigente es de ${item.sizeLabel} y el cliente está comprando ${pedidas.join(" o ")}. ` +
        "Esa cotización NO le sirve y el bot NO puede arreglarla escribiendo: la única salida es generar una nueva."
      : null,
    cotizacion
      ? `Cotización vigente: ${cotizacion.quote_number} · total $${Number(cotizacion.total).toFixed(2)}` +
        (cotizacion.items ?? []).map((i) => lineaDeLaCotizacionVigente(i, politica.promocionDeTemporada)).join("")
      : "Cotización vigente: ninguna",
    // SIN ESTA LÍNEA EL REVISOR BORRA EL DESCUENTO (26-ago). El texto y su
    // historia viven en `domain/promocion.ts`, que también lo nombra como 3x4
    // cuando ese es el modo vigente. Sin cotización y con la 3x4 vigente va un
    // hecho fijo (revisión del 26-oct): «¿tienen el 3x4?» antes de dar la
    // medida no tiene ahorro que citar, y el revisor tachaba el «sí».
    hechoDeLaPromocion(ahorro, item?.code ? modoDelCodigo(item.code) : modoDelNegocio()),
    // LA PROMOCIÓN DE TEMPORADA (Black Friday de Depot, nov-2026): el revisor
    // tiene que ver las mismas cifras que el vendedor, o tacha «$20 la
    // alineación» por inventado — y tiene que saber qué SÍ es inventado (el
    // 60 % en otra marca o en las 4 llantas). Null fuera de fechas o sin promo.
    hechoDeTemporadaParaElGuardian({
      beneficios: beneficios.map((b) => b.text),
      conAceites: /aceite|lubricante/i.test(`${borrador}\n${historial}`),
    }),
    respaldados.length
      ? `Servicios y beneficios respaldados (lo ÚNICO que el bot puede prometer como incluido): ${respaldados.join(" · ")}`
      : "Servicios y beneficios respaldados: ninguno cargado — el borrador no puede prometer nada como incluido",
    listaEnPantalla ? hechoDeLaLista(listaEnPantalla.lista, listaEnPantalla.cantidad, opciones.tipo === "seguimiento") : null,
    // Sprint 2 (Competimotor, F-03): qué opciones en pantalla están en una promoción vigente y cuáles NO.
    listaEnPantalla && politica.ventaConDosPrecios ? hechoDePromocionesEnPantalla(listaEnPantalla.lista) : null,
    opciones.avisoRegistrado === undefined ? null : hechoDelAvisoAlAsesor(opciones.avisoRegistrado),
    ...(catalogoHoy.length ? ["", ...catalogoHoy] : []),
    "",
    "== CONVERSACIÓN (vieja → nueva) ==",
    historial,
    ...(huella.length
      ? [
          "",
          "== LO QUE EL BOT HIZO ESTE TURNO (herramientas) ==",
          ...huella.map((h) => `${h.herramienta}(${h.argumentos}) → ${h.resultado}`),
        ]
      : []),
    // HECHO DURO para la regla del 1-sep (conv 13615): si este turno mostró
    // las opciones SIN entregar recomendación, el cliente todavía no eligió —
    // un borrador que anuncie o adjunte una cotización es cotizacion_sin_eleccion
    // y la corrección deja las opciones con su menú de preferencia. El dato en
    // el historial no alcanzó: el revisor lo tenía a la vista y priorizó otra
    // categoría, así que se le dice con todas sus letras.
    huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"recomendacion_entregada":false'))
      ? "OPCIONES RECIÉN MOSTRADAS SIN ELECCIÓN: este turno el cliente solo preguntó (precio/medida) y el bot le mostró el menú de opciones. NO eligió ninguna todavía. Si el borrador anuncia, adjunta o promete una cotización, es **cotizacion_sin_eleccion** (alta) y la corrección la quita, dejando las opciones con su lista de precios y «¿Le cotizo la 1, la 2 o la 3?»."
      : null,
    // HECHO DURO para la conv 13635 (1-sep): la recomendada es una EQUIVALENTE
    // y la herramienta ya cerró con la pregunta de consentimiento. El revisor
    // tiene que saber que ESA pregunta es obligatoria —no una pregunta_de_mas—
    // y que la cotización todavía no puede salir ni prometerse.
    // HECHO DURO (conv 3, 7-sep 11:32): con UNA sola opción la pieza cierra
    // «¿Se la cotizo?» a propósito —no hay menú posible— y el revisor la quitó
    // como pregunta_de_mas, dejando el turno sin salida.
    huella.some((h) => h.herramienta === "preparar_opciones" && (h.resultado.includes('"unica_opcion":true') || /¿Se la cotizo\?/.test(h.resultado)))
      && !huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"unica_cotizada_directo":true'))
      ? "ÚNICA OPCIÓN EN PANTALLA: la pieza trae una sola llanta y cierra con «¿Se la cotizo?». Esa pregunta es la legítima del turno y se conserva TAL CUAL: NO es pregunta_de_mas, NO la reemplaces por un menú de preferencia (no hay entre qué elegir) ni por otra redacción («¿avanzamos con esta opción?»): el «sí» del cliente solo abre la cotización si la pregunta habla de cotizar."
      : null,
    // HECHO DURO (conv +593 99 842 8277, 25 y 27-sep): UNA sola llanta y el
    // cliente ya pidió el precio → la pieza dice «Es la única que tengo…» SIN
    // pregunta y la cotización sale en este mismo turno. Sin este hecho el
    // revisor «completaba» el cierre con «¿Se la cotizo?» (la pregunta que el
    // cliente ya contestó pidiendo el precio) o borraba el precio y la frase.
    huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"unica_cotizada_directo":true'))
      ? "ÚNICA OPCIÓN, PRECIO YA PEDIDO: el cliente pidió el precio/la cotización y hay UNA sola llanta. La pieza dice «Es la única que tengo…» con su precio y la cotización sale en este mismo turno. Esa frase y ese precio son ciertos y se conservan TAL CUAL. PROHIBIDO agregar «¿Se la cotizo?», «¿avanzamos?» o cualquier pregunta de permiso: ya la pidió. NO es cotizacion_sin_eleccion: el pedido del cliente ES la elección."
      : null,
    huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"recomendacion_ofrecida":true'))
      ? "RECOMENDACIÓN ENTREGADA SIN ELECCIÓN: el cliente pidió recomendación o contó su uso, y la pieza ya le entrega la recomendada y cierra ofreciendo cotizarla («¿Se la cotizo?»). Esa oferta es la legítima del turno y se conserva TAL CUAL: NO es pregunta_de_mas ni cotizacion_sin_eleccion, y NO la reemplaces por el menú de preferencia."
      : null,
    // El seguimiento de UNA sola opción cierra «si le sirve, ¿se la cotizo?» a
    // propósito (plantilla del 19-sep): sin elección no se puede cotizar y no
    // hay menú posible. 19–21 sep, convs 21314, 21708, 21847, 21885: el revisor
    // la marcaba como pregunta_de_mas y la reescribía.
    opciones.tipo === "seguimiento" && /¿se la cotizo\?/i.test(borrador)
      ? "SEGUIMIENTO DE OPCIÓN ÚNICA: «¿se la cotizo?» es la pregunta legítima de este recordatorio (una sola llanta, sin elección todavía). Se conserva: NO es pregunta_de_mas."
      : null,
    // Sprint 4 (auditoría Competimotor 26-nov, F-05 D): los dos seguimientos de
    // Competimotor dicen cosas distintas y cierran con sí/no. Sin este hecho el
    // revisor los «completaba» pegando otra vez la lista de opciones (el calco
    // que se quería quitar) o los cambiaba por «quedo pendiente de su mensaje».
    opciones.tipo === "seguimiento" && politica.seguimientos && /¿(?:Se la separo|Le agendo una cita|se la cotizo)\?/i.test(borrador)
      ? "SEGUIMIENTO CON PREGUNTA DE SÍ/NO: este recordatorio aporta UN dato nuevo (la llanta con su precio en efectivo, o lo incluido y la dirección) y cierra con «¿Se la separo?», «¿se la cotizo?» o «¿Le agendo una cita?». Esa pregunta es la legítima y se conserva TAL CUAL: NO es pregunta_de_mas. PROHIBIDO agregarle la lista de opciones (el cliente ya la vio) y PROHIBIDO cambiarlo por «quedo pendiente de su mensaje» o «quedo atento»: un seguimiento sin dato ni pregunta no se envía."
      : null,
    hechoDelTextoEnPrueba(),
    hechoDeLaLlanta,
    // HECHO DURO (auditoría 25-27 sep, convs 23356 ×5 y 23561): la herramienta
    // rechazó cotizar por falta de autorización, el candado
    // `pregunta_legitima_tras_cotizacion_bloqueada` dejó «¿Se la cotizo?» y el
    // revisor la borró por la regla 15 poniendo la pregunta del local. El
    // cliente que ya había elegido con sus palabras se quedó con precio y sin
    // cotización. Las dos capas eran correctas por separado; esto las alinea.
    // …salvo con la ÚNICA cuyo precio ya se pidió (`unica_cotizada_directo`): ahí
    // el bloqueo es un fallo nuestro, no falta de sí del cliente, y forzar el
    // «¿Se la cotizo?» es pedirle permiso por lo que ya pidió (V5b, 28-sep).
    huella.some((h) => h.herramienta === "generar_cotizacion" && h.resultado.includes("este turno no autorizó cotizar llantas"))
      && !huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"unica_cotizada_directo":true'))
      ? "COTIZACIÓN BLOQUEADA ESTE TURNO POR FALTA DE AUTORIZACIÓN: la herramienta no cotizó porque no reconoció un sí ni una elección en el mensaje del cliente. El borrador debe cerrar con «¿Se la cotizo?» sola en su bloque: esa pregunta es la legítima del turno y se conserva TAL CUAL — NO es pregunta_de_mas, NO la reemplaces por la pregunta del local ni por «¿avanzamos?». Si el borrador no la trae, la corrección la agrega. PROHIBIDO anunciar o prometer la cotización: este turno no salió."
      : null,
    huella.some((h) => h.herramienta === "preparar_opciones" && h.resultado.includes('"consentimiento_pendiente":true'))
      ? "RECOMENDADA EQUIVALENTE PENDIENTE DE CONSENTIMIENTO: la llanta recomendada este turno es de OTRA medida que la pedida, y el bot todavía no tiene su sí. El borrador DEBE terminar con la pregunta «¿Le cotizo la <llanta> en <medida>?» sola en su bloque: esa pregunta es la legítima de la regla 15, NO es pregunta_de_mas — no la quites, no la reescribas y no la cambies por «si acepta esa equivalente» ni por «¿quiere que le envíe esa opción?». Si el borrador no la trae, es **recomendacion_sin_pregunta** (alta) y la corrección la agrega en bloque aparte. Y como no hay cotización este turno, PROHIBIDO anunciarla o prometerla."
      : null,
    ...(opciones.tipo === "seguimiento" ? ["", INSTRUCCIONES_SEGUIMIENTO] : []),
    "",
    opciones.tipo === "seguimiento"
      ? "== SEGUIMIENTO QUE EL BOT QUIERE ENVIAR =="
      : "== BORRADOR QUE EL BOT QUIERE ENVIAR ==",
    borrador,
  ].filter((linea) => linea !== null).join("\n");
}

/** Interpreta la salida del modelo con la red de seguridad puesta. */
export function aplicarVeredicto(borrador: string, crudo: unknown): RevisionGuardian {
  const parsed = VeredictoSchema.safeParse(crudo);
  if (!parsed.success) {
    return {
      texto: borrador,
      veredicto: "sin_revision",
      hallazgos: [{
        categoria: "otro",
        severidad: "alta",
        detalle: "Mensaje enviado sin revisión: el guardián devolvió una salida estructurada inválida.",
      }],
    };
  }
  const v = parsed.data;
  const corregido = v.texto_corregido.trim();
  // Una «corrección» vacía o idéntica no es corrección: se aprueba con hallazgos.
  if (v.veredicto === "corregir" && corregido && corregido !== borrador.trim()) {
    return { texto: corregido, veredicto: "corregir", hallazgos: v.hallazgos };
  }
  return { texto: borrador, veredicto: "aprobar", hallazgos: v.hallazgos };
}

/**
 * Revisa el borrador y devuelve el texto que de verdad se envía.
 *
 * Nunca lanza y nunca devuelve vacío: en cualquier fallo, el borrador original
 * sale tal cual y la conversación no se entera de que el guardián existe.
 */
export async function revisarConGuardian(
  conversation: { id: number; current_cycle: number; stage: Stage; phone?: string | null },
  borrador: string,
  huella: readonly HuellaHerramienta[] = [],
  opciones: OpcionesRevision = {},
  dependencias: DependenciasGuardian = {},
): Promise<RevisionGuardian> {
  const sinRevision: RevisionGuardian = { texto: borrador, veredicto: "sin_revision", hallazgos: [] };
  // Canary por cliente (agent/canary.ts): el revisor del grupo barato es el barato.
  const modeloGuardian = modeloCanary("guardian", conversation.phone, config.openai.guardianModel);
  let activo = false;
  let inicio = Date.now();
  const timeoutMs = dependencias.timeoutMs ?? GUARDIAN_TIMEOUT_MS;
  try {
    const cfg = await getGuardianConfig();
    if (!cfg.activo) return sinRevision;
    activo = true;

    inicio = Date.now();
    const contexto = await armarContexto(
      conversation.id, conversation.current_cycle, borrador, huella, opciones,
    );
    const reasoningEffort = chatReasoningEffort(modeloGuardian, false);
    const completar = dependencias.completar ?? (() => completarChat(openai, {
        model: modeloGuardian,
        messages: [
          { role: "system", content: INSTRUCCIONES },
          { role: "user", content: contexto },
        ],
        response_format: ESQUEMA_SALIDA as never,
        // GPT-5 comparte este presupuesto entre razonamiento y JSON visible.
        // Con 1200, 16/110 turnos del lote real no produjeron un objeto válido.
        max_completion_tokens: 2000,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        stream: false,
      }, { esfuerzo: config.anthropic.effortGuardian, tiempoClaudeMs: GUARDIAN_TIEMPO_CLAUDE_MS }));
    const respuesta = await conTiempoMaximo(completar(), timeoutMs);
    const ms = Date.now() - inicio;
    const texto = respuesta.choices[0]?.message?.content ?? "";
    const revision = aplicarVeredicto(borrador, texto ? JSON.parse(texto) : null);
    // Si Claude falló y revisó el respaldo, se registra y se cobra a quien revisó.
    const modeloQueReviso = modeloQueAtendio(respuesta, modeloGuardian);

    await logAiRun({
      conversationId: conversation.id,
      stage: conversation.stage,
      model: modeloQueReviso,
      latencyMs: ms,
      inputTokens: respuesta.usage?.prompt_tokens ?? 0,
      outputTokens: respuesta.usage?.completion_tokens ?? 0,
      cachedInputTokens: respuesta.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      cacheWriteTokens: tokensEscritosEnCache(respuesta),
      route: rutaCanary(opciones.tipo === "seguimiento" ? "guardian_seguimiento" : "guardian", conversation.phone),
      callType: "guardian",
      tools: [marcaDelRespaldo(respuesta)].filter((marca): marca is string => marca !== null),
    }).catch(() => undefined);

    await sql`
      insert into guardian_reviews (
        conversation_id, cycle, model, verdict, findings, original_text, corrected_text, latency_ms
      ) values (
        ${conversation.id}, ${conversation.current_cycle}, ${modeloQueReviso},
        ${revision.veredicto}, ${sql.json(revision.hallazgos as never)}, ${borrador},
        ${revision.veredicto === "corregir" ? revision.texto : null}, ${ms}
      )
    `;

    // Solo las correcciones con hallazgo alto llegan al tab de Errores: son
    // las que el asesor debe mirar. El resto vive en el informe del guardián.
    //
    // `tono` y `otro` quedan fuera del aviso aunque vengan en alta: en 7 días
    // fueron 11 de los hallazgos altos y ninguno era «mira este chat ahora».
    // Siguen contando en el informe semanal, que es la herramienta de mejora.
    const alto = revision.hallazgos.find(
      (h) => h.severidad === "alta" && !CATEGORIAS_SIN_ALERTA.has(h.categoria),
    );
    if (revision.veredicto === "corregir" && alto) {
      await createBotAlert({
        conversationId: conversation.id,
        cycle: conversation.current_cycle,
        type: "guardian_correccion",
        priority: "high",
        summary: `El guardián corrigió la respuesta: ${alto.categoria}`,
        exactReason: alto.detalle,
        suggestedAction: "Revisa el chat: el error se corrigió antes de enviarse, pero delata qué está fallando en el bot.",
        dedupeKey: `guardian:${conversation.id}:${conversation.current_cycle}:${alto.categoria}:${alto.detalle.slice(0, 60)}`,
      }).catch(() => undefined);
    }

    // La repetición que vale es la que el guardián ve ENTENDIENDO el chat: en 7
    // días marcó 9, contra 14 en un solo día del detector de texto. Cuando la
    // marca en alta, el tab de errores recibe la alerta de siempre —misma
    // clave diaria— y así el asesor tiene una sola fuente con juicio real.
    const repeticion = revision.hallazgos.find(
      (h) => h.categoria === "repeticion" && h.severidad === "alta",
    );
    if (revision.veredicto === "corregir" && repeticion) {
      await crearAlertaRepeticion({
        conversationId: conversation.id,
        cycle: conversation.current_cycle,
        exactReason: repeticion.detalle,
        suggestedAction:
          "El guardián ya corrigió este mensaje, pero el bot está dando vueltas: revisa el chat.",
        fuente: "guardian",
        // Alerta de panel: el aviso por WhatsApp se reserva para la doble señal
        // del detector, que es la que indica que el cliente está atascado AHORA.
        avisarAsesor: false,
      }).catch(() => undefined);
    }
    return revision;
  } catch (error) {
    console.warn("👼 Guardián falló abierto (se envía el borrador):", error instanceof Error ? error.message : error);
    if (activo) {
      await registrarFalloAbierto({
        conversation,
        borrador,
        model: modeloGuardian,
        latencyMs: Date.now() - inicio,
        timeoutMs,
        error,
      });
    }
    return sinRevision;
  }
}

/**
 * La lista documentada de la semana: qué encontró, cuántas veces y dónde.
 * Es el insumo con el que se identifican causas y se arregla de raíz.
 */
export async function informeGuardian(dias: number): Promise<{
  desde: string;
  revisiones: number;
  correcciones: number;
  porCategoria: Array<{ categoria: string; severidad: string; veces: number }>;
  hallazgos: Array<{
    conversationId: number; fecha: string; veredicto: string;
    categoria: string; severidad: string; detalle: string;
  }>;
}> {
  const desde = new Date(Date.now() - dias * 86_400_000);
  const filas = await sql<{
    conversation_id: number; verdict: string; findings: unknown; created_at: Date;
  }[]>`
    select conversation_id, verdict, findings, created_at from guardian_reviews
    where created_at >= ${desde} order by created_at desc
  `;
  const hallazgos: Array<{ conversationId: number; fecha: string; veredicto: string; categoria: string; severidad: string; detalle: string }> = [];
  const conteo = new Map<string, number>();
  for (const fila of filas) {
    const lista = Array.isArray(fila.findings) ? fila.findings : [];
    for (const h of lista) {
      const parsed = HallazgoSchema.safeParse(h);
      if (!parsed.success) continue;
      hallazgos.push({
        conversationId: fila.conversation_id,
        fecha: fila.created_at.toISOString(),
        veredicto: fila.verdict,
        ...parsed.data,
      });
      const clave = `${parsed.data.categoria}|${parsed.data.severidad}`;
      conteo.set(clave, (conteo.get(clave) ?? 0) + 1);
    }
  }
  return {
    desde: desde.toISOString(),
    revisiones: filas.length,
    correcciones: filas.filter((f) => f.verdict === "corregir").length,
    porCategoria: [...conteo.entries()]
      .map(([clave, veces]) => {
        const [categoria, severidad] = clave.split("|");
        return { categoria, severidad, veces };
      })
      .sort((a, b) => b.veces - a.veces),
    hallazgos,
  };
}

/** La carga y la dirección que pidió el cliente en el ciclo, como hecho para el revisor. */
function hechoDeRequisitosDelCliente(textosDelCiclo: readonly (string | null)[]): string | null {
  const textos = textosDelCiclo.map((t) => t ?? "");
  const carga = requisitoDeCarga(textos);
  const direccion = direccionVigente(textos);
  const partes = [
    carga
      ? `su llanta pide ${carga.indice ? `índice de carga ${carga.indice} o más` : "carga Extra Load (XL)"}: una de otra medida que no la lleve (sin XL, más angosta o con índice menor) NO es equivalente`
      : null,
    direccion
      ? `pidió una llanta ${direccion === "mas_ancha" ? "MÁS ANCHA" : direccion === "mas_angosta" ? "MÁS ANGOSTA" : direccion === "mas_alta" ? "MÁS ALTA" : "MÁS BAJA"} que la suya: una que vaya para el otro lado NO es equivalente`
      : null,
  ].filter(Boolean);
  return partes.length
    ? `LO QUE EL CLIENTE PIDIÓ ADEMÁS DE LA MEDIDA: ${partes.join("; ")}. Si la herramienta dijo que una opción NO es equivalente por esto, tu corrección NO la llama «equivalente» ni dice que «le entra».`
    : null;
}

