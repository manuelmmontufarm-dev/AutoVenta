import type { Stage } from "./pipeline.js";
import { lineaDeLista, preguntaDeLaLista, type LineaDeLista } from "./listaDeOpciones.js";
import { nombreSaludable } from "./saludo.js";
import { INVITACION_COMPRA_A_DISTANCIA, type SinVisita } from "./compraADistancia.js";
import { esElDiaDeLaVisita, yaPasoElDiaDeLaVisita } from "./fechaDeVisita.js";
import { aroDeLaEtiqueta } from "./tireSize.js";
import type { ObjecionALaLlanta, OrigenDeLaLlanta } from "./llantaDelSeguimiento.js";

export type FollowUpMessageKind =
  | "in_window_first"
  | "in_window_second"
  | "post_window"
  | "advisor_review";

export interface FollowUpMessageContext {
  name?: string | null;
  stage: Stage;
  tireSize?: string | null;
  selectedProductCode?: string | null;
  /**
   * El nombre legible de la llanta elegida («KENDA KR20»), para escribirlo en
   * el mensaje. `selectedProductCode` es un SKU interno («35405026») y llegó a
   * salirle al cliente tal cual — «la opción 35405026» — porque era lo único
   * que este contexto traía (pendiente anotado en la auditoría del 27-ago).
   * El código queda como SEÑAL de que hay producto elegido; al texto solo va
   * esta etiqueta, y si falta, la medida.
   */
  selectedProductLabel?: string | null;
  nearestStore?: string | null;
  customerCommitment?: string | null;
  /**
   * El día que el cliente dijo que viene, ya interpretado (conversations.visit_date).
   * Sin este dato el seguimiento volvía a preguntar «¿qué día te queda mejor?»
   * a quien ya había contestado «el viernes» — la amnesia que Manuel cazó el
   * 18-ago en el chat de +593 99 874 7699.
   */
  visitDate?: Date | null;
  /**
   * La hora en palabras del cliente («de 4 a 5 pm»), de
   * `conversations.visit_time_label`. La hora que lleva dentro `visitDate` es
   * relleno: escribirla convierte el recordatorio en una cita inventada.
   */
  visitTimeLabel?: string | null;
  /** El local cierra el día de su visita (feriado cargado después de agendar). Lo decide quien llama, con el horario real. */
  visitaEnDiaCerrado?: boolean;
  quoteNumber?: string | null;
  activeDiscountAmount?: number | null;
  activeDiscountCondition?: string | null;
  activeDiscountFinalTotal?: number | null;
  /**
   * El bloque de mapas ya armado por quien llama (`buildStoreLinksBlock`): los
   * dos locales, o solo el suyo si ya eligió. Llega hecho para que este módulo
   * siga siendo dominio puro — aquí no se sabe qué locales tiene el negocio.
   */
  storeLinks?: string | null;
  /**
   * Cuántas llantas trajo la última pieza de opciones del ciclo. Sin este dato
   * la plantilla de «eligiendo» decía «compararla con la otra alternativa» a
   * 22 clientes que tenían UNA sola opción en pantalla (auditoría 2-6 sep,
   * conv 13825). `null` = no hubo pieza o no se sabe.
   */
  optionsCount?: number | null;
  /**
   * Las opciones de la última pieza CON PRECIO (`listaDeLaPieza`), tal como el
   * cliente las vio escritas. Con ella el seguimiento le repite los números en
   * vez de preguntarle qué prioriza — familia «nunca vio un precio escrito»
   * (~25 chats, caso +593 99 571 0785). `null` = la pieza no las guardó.
   */
  optionsList?: { lista: readonly LineaDeLista[]; cantidad: number } | null;
  /**
   * Los nombres de las opciones, en el orden que el cliente leyó (1, 2, 3).
   * Cuando no hay lista con precios —no se pudo decir un precio fiable (sin
   * stock, catálogo sin cargar) o la lista ya salió en un seguimiento
   * anterior— el texto nombra las opciones sin decir un número.
   */
  optionsNames?: readonly string[];
  /** La lista con precios ya salió en un seguimiento anterior del ciclo. */
  listaYaEnviada?: boolean;
  /** Algún precio de la lista vigente difiere del que el cliente vio con la lámina. */
  preciosDeHoy?: boolean;
  /**
   * El cliente ya contestó el menú Costo/Equilibrio/Premium (o eligió por
   * nombre). Con esto en true, preguntarle «¿qué prioriza?» o «¿cuál le
   * gustó más?» es repreguntar: 9 seguimientos lo hicieron en la ventana
   * (conv 15193, «Premium»).
   */
  preferenceAnswered?: boolean;
  /** El cliente ya explicó que no tiene/ubica la medida o numeración. */
  customerHasNoTireSize?: boolean;
  /**
   * El cliente ya pidió el precio o la cotización en este ciclo. Con UNA sola
   * opción, preguntarle «¿se la cotizo?» es pedir permiso por lo ya pedido
   * (conv +593 99 842 8277, 25-27 sep): el seguimiento habla de su cotización
   * y pide solo lo que falta, la cantidad. Ver `domain/cotizarLaUnica.ts`.
   */
  customerAskedPrice?: boolean;
  /**
   * La cantidad que el cliente ya fijó (`conversations.selected_quantity`, el
   * dueño de ese dato). Con ella el seguimiento no vuelve a pedirla.
   */
  selectedQuantity?: number | null;
  /**
   * El cliente NO va a pasar por el local (`porQueNoPasaPorElLocal`): compra a
   * distancia o está fuera de Quito. Sin mapas, y a quien compra a distancia
   * se le habla de pago y envío, no de visita (familia 2-E, 28-sep: 6 de 6
   * borradores llevaban los dos links y el guardián los quitaba).
   */
  sinVisita?: SinVisita | null;
  /**
   * ¿Hay en el catálogo, en la medida exacta, una llanta con stock para el
   * juego (`selectedQuantity`, o 4)? `false` = no alcanza: ofrecerle «las
   * opciones que tengo en su medida» contradice lo que el bot ya le dijo
   * (28783: había 1 llanta; 18 de los 145 «¿Le mando las opciones?» corregidos
   * eran esto). `null`/ausente = no se sabe, se ofrece como antes.
   */
  juegoEnSuMedida?: boolean | null;
  /** La última lámina era de medidas equivalentes, no de la pedida (`metadata.equivalentes`). */
  optionsEquivalentes?: boolean;
  /**
   * Los locales del negocio, para preguntar a cuál va cuando todavía no eligió
   * («¿le ayudo a dejar lista la visita?» se corrigió 49 de 49 veces).
   */
  storeNames?: readonly string[] | null;
  /**
   * Sprint 4 (Competimotor, `politica.seguimientos`): los dos seguimientos
   * dicen cosas DISTINTAS y terminan en una pregunta de sí/no. El 1.º recuerda
   * la recomendada con su precio en efectivo; el 2.º, lo incluido en la compra
   * y dónde queda el local. Sin el campo (Depot), los de siempre.
   */
  seguimientoConPregunta?: { incluido: string; direccion: string } | null;
  /**
   * La llanta que el 1.º seguimiento recuerda (la cotizada, la elegida o la
   * recomendada de la lámina) y su precio en efectivo o transferencia por
   * llanta. `efectivo: null` = no hay un precio fiable: no se dice ninguno.
   */
  recomendada?: LlantaDelSeguimiento | null;
}

/**
 * La llanta del 1.º seguimiento, con lo que se sabe de ella por HECHOS (Sprint 3,
 * auditoría 9-dic). Los campos nuevos son opcionales: sin ellos (quien no los
 * junta) el texto sale como antes.
 */
export interface LlantaDelSeguimiento {
  nombre: string;
  efectivo: number | null;
  cantidad: number;
  /** Cotizada → elegida por el cliente → recomendada por la lámina: en ese orden manda. */
  origen?: OrigenDeLaLlanta;
  /** La medida de ESA llanta (catálogo o cotización), no la de la ficha. `null` = no se nombra medida. */
  medida?: string | null;
  /**
   * El cliente escribió (o mandó en foto) esa medida, o ya hay cotización. En
   * `false` el seguimiento no nombra una llanta con medida: pide la medida (3640:
   * «185/15» → «WINRUN R330 185R15» de una lámina de 185/55 y 185/60).
   */
  medidaConfirmada?: boolean;
  /**
   * La medida que el cliente SÍ escribió, cuando no es la de la llanta (3640:
   * «185/15» → 185R15 contra 185/55R15). Con ella la pregunta nombra las dos.
   */
  medidaDelCliente?: string | null;
  /** Lo último del cliente fue «está caro» o un rechazo (`objecionALaLlanta`). */
  objecion?: ObjecionALaLlanta | null;
  /** La más barata de su medida, si es OTRA y cuesta menos (para el «está caro» / rechazo). */
  masBarata?: { nombre: string; medida: string | null; efectivo: number | null; cantidad: number } | null;
}

/** Seguimiento de la única opción cuando el precio ya se pidió: sin «¿se la cotizo?». */
function seguimientoDeUnicaConPrecio(
  kind: FollowUpMessageKind,
  prefix: string,
  product: string,
  size: string,
  cantidad: number | null,
): string {
  // Ni «ya tengo lista su cotización» ni «se la envío al momento»: el
  // seguimiento no genera nada y el guardián lo marcaba promesa_incumplible.
  // Con la cantidad ya dada tampoco se pide otra vez (V5b: «4 llantas»).
  if (cantidad) {
    return kind === "in_window_second"
      ? `😊 Sigo pendiente de su cotización por las ${cantidad} llantas${product}${size}. Cuando quiera, seguimos por aquí.`
      : `${prefix}🛞 Quedó pendiente su cotización por las ${cantidad} llantas${product}${size}. Cuando usted diga, avanzamos. 😊`;
  }
  return kind === "in_window_second"
    ? `😊 Sigo pendiente de su cotización${product}${size}. Cuando me confirme cuántas llantas lleva, avanzamos con ella.`
    : `${prefix}🛞 Quedó pendiente su cotización${product}${size}: cuando me confirme cuántas llantas lleva, avanzamos con ella. 😊`;
}

/**
 * ¿Este seguimiento tiene que llevar los mapas pegados?
 *
 * Joaquín, 25-ago: «si a las ~3 horas no contesta, que el seguimiento mande las
 * ubicaciones (los dos links)». El caso es el cliente que recibió la cotización
 * y la pregunta por día y local, y no contestó ninguna de las dos: mandarle otra
 * vez la pregunta pelada no le agrega nada — los mapas sí, porque el dato que le
 * falta para contestar es justamente dónde queda cada local.
 *
 * Sí se repiten a propósito, aunque ya hayan salido con la pregunta. Ese es el
 * punto: el turno anterior no logró respuesta.
 *
 * Condiciones: solo en ventana (fuera de ella manda una plantilla de Meta, con
 * su copy fijo), solo con cotización viva —sin cotización todavía no hay visita
 * que coordinar y el mapa es ruido— y solo si falta el local o el día. Con los
 * dos datos en la mano el portón `visita_agendada` ni siquiera deja salir el
 * seguimiento.
 */
export function followUpNeedsStoreLinks(
  context: FollowUpMessageContext,
  kind: FollowUpMessageKind,
): boolean {
  if (kind !== "in_window_first" && kind !== "in_window_second") return false;
  if (context.sinVisita) return false;
  if (!context.storeLinks?.trim()) return false;
  if (!context.quoteNumber) return false;
  return !context.nearestStore || !context.visitDate;
}

/** Extrae un código de modelo escrito explícitamente por un asesor (ej. R380, KR33A). */
export function inferProductCode(text?: string | null): string | null {
  if (!text) return null;
  const candidates = text.toUpperCase().match(/\b[A-Z][A-Z0-9-]{2,14}\b/g) ?? [];
  return candidates.reverse().find((value) =>
    /\d/.test(value) && !/^R\d{2}$/.test(value) && !/^(?:USD|IVA)\d*$/.test(value)
  ) ?? null;
}

function questionPrefix(context: FollowUpMessageContext, kind: FollowUpMessageKind): string {
  // Solo un nombre de pila de verdad: un perfil como «Hannan&Jahir😍» o «PITSTOP» no se saluda.
  const name = nombreSaludable(context.name);
  // Solo el contacto tardío vuelve a usar un saludo; dentro de una conversación
  // activa se continúa el hilo sin reiniciar la conversación.
  return kind === "post_window" && name ? `Hola, ${name} 👋 ` : "";
}

/** «viernes 22 de agosto», en hora de Ecuador: el cliente lee días, no ISO. */
function diaVisita(fecha: Date): string {
  return new Intl.DateTimeFormat("es-EC", {
    timeZone: "America/Guayaquil",
    weekday: "long",
    day: "numeric",
    month: "long",
    // Sin la coma que mete Intl («viernes, 22 de agosto»): en un WhatsApp se
    // escribe como se dice.
  }).format(fecha).replace(",", "");
}

/** «viernes 22 de agosto de 4 a 5 pm» — el día, y la hora solo si la dijo él. */
function cuandoVisita(fecha: Date, franja?: string | null): string {
  const dia = diaVisita(fecha);
  return franja?.trim() ? `${dia} ${franja.trim()}` : dia;
}

/**
 * CON UN SOLO LOCAL, EL LOCAL YA ESTÁ ELEGIDO (Sprint 4, auditoría Competimotor
 * 26-nov, chat 1375). `nearest_store` queda vacío cuando el cliente nunca tuvo
 * que elegir —Competimotor tiene uno—, y con el local vacío el seguimiento caía
 * en «Me quedé pendiente de lo que me comentó: "Para el viernes". ¿Qué día le
 * quedaría más cómodo?» aunque la visita del viernes estaba registrada. Con dos
 * o más locales (Depot) no cambia nada.
 */
export function conElLocalUnico(context: FollowUpMessageContext): FollowUpMessageContext {
  const locales = (context.storeNames ?? []).filter(Boolean);
  if (context.nearestStore || locales.length !== 1) return context;
  return { ...context, nearestStore: locales[0] };
}

/**
 * ¿Este seguimiento no dice NADA? (Sprint 4, chat 1273, para todos los clientes.)
 *
 * «Claro, quedo pendiente de su mensaje cuando pueda retomarlo 👍» salió dos
 * veces al día siguiente de que el cliente dijo que él escribía: era lo que el
 * Guardián dejaba al «corregir» un recordatorio que ya no correspondía. Un
 * mensaje que solo dice «quedo pendiente / atento» no le da al cliente ni un
 * dato ni una pregunta: no es un seguimiento, es ruido. No se manda jamás.
 */
export function seguimientoSinContenido(texto: string | null | undefined): boolean {
  const n = (texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (!n) return true;
  if (/[?¿\d$]/.test(n) || n.length > 140) return false;
  const limpio = n.replace(/[^a-z\s,.]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:claro|listo|perfecto|ok|bueno|entendido|de acuerdo|con gusto)[\s,.]+)*(?:quedo|quedamos|sigo|seguimos|estare|estaremos)\s+(?:muy\s+)?(?:pendientes?|atent[oa]s?)\b[^.]*\.?$/.test(limpio);
}

const dinero = (v: number) => `$${v.toFixed(2)}`;

/**
 * Los dos seguimientos de Competimotor (Sprint 4, familia F-05 D). En la
 * auditoría 138 chats recibieron dos seguimientos con la lista entera repetida
 * («Estas son las opciones…» y «Sigo pendiente de las opciones…») y respondieron
 * 31. Lo que sí revivió chats fue una pregunta de sí/no (605, 636).
 *
 * SPRINT 3 (auditoría 9-dic-2026, «seguimiento que no lee el chat»: 66 errores
 * en 57 chats; «¿Le agendo una cita?» respondido el 4 %): el texto sale de los
 * HECHOS de la conversación, no de una plantilla fija.
 *  · La llanta nombrada: cotizada → elegida por el cliente → recomendada
 *    (3810 eligió la Winrun y le recordaron la Kenda). Con su PROPIA medida,
 *    nunca la de la ficha pegada a otra llanta.
 *  · Sin medida confirmada por el cliente no se nombra llanta: se pide la
 *    medida (3640, 2664, 2770, 2927).
 *  · Tras «está caro» o un rechazo no se recuerda la misma: la más barata de su
 *    medida si es otra, o ninguna (3038, 2022, 2052, 2892).
 *  · «¿Le agendo una cita?» SOLO con cotización; sin ella el 2.º pregunta por
 *    la llanta y no repite el INCLUYE (422, 3461, Mundillantas 206).
 *  · La dirección va una sola vez: si el mensaje lleva el bloque de mapas, la
 *    frase «Estamos en…» no (Mundillantas 33).
 * Devuelve null si no hay nada concreto que decir (sigue el resto de reglas).
 */
function seguimientoConPreguntaDeSiNo(
  context: FollowUpMessageContext,
  kind: FollowUpMessageKind,
  datos: { incluido: string; direccion: string },
): string | null {
  const r = context.recomendada ?? null;
  const llanta = r?.nombre?.trim() || context.selectedProductLabel?.trim() || null;
  // Sin el hecho del origen (quien no lo junta), la cotización la marca quoteNumber como antes.
  const cotizada = r?.origen ? r.origen === "cotizada" : Boolean(context.quoteNumber);
  const medida = r && r.medida !== undefined ? r.medida : context.tireSize ?? null;
  const conMedida = (nombre: string, m: string | null | undefined) => `${nombre}${m ? ` ${m}` : ""}`;
  const cantidad = r?.cantidad ?? context.selectedQuantity ?? null;
  const enEfectivo = (efectivo: number | null | undefined, n: number | null) => efectivo !== null && efectivo !== undefined && efectivo > 0
    ? ` En efectivo o transferencia le queda en *${dinero(efectivo)}* c/u${n && n > 1 ? ` (*${dinero(Math.round(efectivo * n * 100) / 100)}* las ${n})` : ""}.`
    : "";

  // «Está caro» o «ninguna»: la misma no se recuerda. La más barata de su medida
  // si es otra; si no hay, una pregunta abierta que no nombra llanta.
  if (r?.objecion) {
    const barata = r.masBarata ?? null;
    if (barata) {
      const cual = `*${conMedida(barata.nombre, barata.medida)}*`;
      const precio = enEfectivo(barata.efectivo, barata.cantidad);
      return kind === "in_window_second"
        ? `😊 Si busca algo más económico, tengo la ${cual}.${precio} ¿Se la cotizo?`
        : r.objecion === "precio"
          ? `🛞 Le entiendo con el precio. La más económica que tengo en su medida es la ${cual}.${precio} Si le sirve, ¿se la cotizo?`
          : `🛞 Si esa no le convenció, la más económica que tengo en su medida es la ${cual}.${precio} Si le sirve, ¿se la cotizo?`;
    }
    return kind === "in_window_second"
      ? "😊 Sigo a la orden: si me dice cuánto quiere invertir o qué marca prefiere, le busco otra opción en su medida. ¿Le ayudo?"
      : "🛞 Si me cuenta cuánto quiere invertir o qué marca prefiere, le busco otra opción en su medida. ¿Le ayudo con eso?";
  }

  // Sin medida confirmada por el cliente (y sin cotización) no se nombra una
  // llanta con medida: lo pendiente es la medida.
  if (r && r.medidaConfirmada === false && !cotizada) {
    const suya = r.medidaDelCliente?.trim();
    const otra = r.medida?.trim();
    if (suya && otra && suya !== otra) {
      return kind === "in_window_second"
        ? `😊 Cuando pueda, ¿me confirma si su llanta es *${suya}* o *${otra}*? Con eso le dejo el precio exacto.`
        : `🛞 Usted me escribió *${suya}* y la que le mostré es *${otra}*: no son la misma medida. Para darle el precio exacto, ¿me confirma qué dice el costado de su llanta o me manda una foto?`;
    }
    return kind === "in_window_second"
      ? "😊 Cuando pueda, ¿me confirma la medida que dice el costado de su llanta? Con eso le dejo el precio exacto."
      : "🛞 Para darle el precio exacto solo me falta confirmar su medida: ¿me escribe la que dice el costado de su llanta (ej. 205/55R16) o me manda una foto?";
  }

  if (kind === "in_window_second") {
    if (cotizada && context.sinVisita === "fuera_de_cobertura") {
      // Fuera de cobertura (3225, Quito): ni cita, ni dirección, ni el INCLUYE de taller.
      return llanta
        ? `😊 Sigo pendiente de su cotización de la *${conMedida(llanta, medida)}*. ¿Seguimos con ella?`
        : "😊 Sigo pendiente de su cotización. ¿Seguimos con ella?";
    }
    if (cotizada) {
      const incluido = datos.incluido.trim().replace(/[.\s]+$/, "");
      // La dirección, UNA vez: si el bloque de mapas va pegado, la frase sobra.
      const donde = datos.direccion.trim() && !followUpNeedsStoreLinks(context, kind) ? ` Estamos en ${datos.direccion.trim()}.` : "";
      return `😊 ${incluido}.${donde} ¿Le agendo una cita?`;
    }
    if (!llanta) return null;
    return r?.origen === "elegida"
      ? `😊 Sigo pendiente de la que eligió, la *${conMedida(llanta, medida)}*. ¿Se la cotizo?`
      : `😊 Sigo pendiente de la *${conMedida(llanta, medida)}*. Si le sirve, ¿se la cotizo?`;
  }

  if (!llanta) return null;
  const precio = r?.efectivo !== null && r?.efectivo !== undefined && r.efectivo > 0
    ? ` Pagando en efectivo o transferencia le queda en *${dinero(r.efectivo)}* c/u${cantidad && cantidad > 1 ? ` (*${dinero(Math.round(r.efectivo * cantidad * 100) / 100)}* las ${cantidad})` : ""}.`
    : "";
  if (cotizada) {
    const juego = cantidad ? `${cantidad} llantas ` : "";
    return `🛞 Su cotización de *${juego}${conMedida(llanta, medida)}* sigue vigente.${precio} ¿Se la separo?`;
  }
  if (r?.origen === "elegida") {
    return `🛞 Sobre la que eligió, la *${conMedida(llanta, medida)}*:${precio.replace(/^ Pagando/, " pagando")} Si le sirve, ¿se la cotizo?`;
  }
  return `🛞 Le recuerdo la que le recomendé: *${conMedida(llanta, medida)}*.${precio} Si le sirve, ¿se la cotizo?`;
}

/**
 * Lo que el constructor anota sobre la rama que usó (el hecho que se guarda al
 * enviar, nunca leído del texto).
 */
export interface SalidaDelSeguimiento {
  /** El texto llevó la lista CON PRECIOS. */
  conLista?: boolean;
  /** Sprint 4: el texto es uno de los dos seguimientos con pregunta de sí/no (Competimotor). */
  conPreguntaDeSiNo?: boolean;
}

export function buildContextualFollowUpMessage(
  context: FollowUpMessageContext,
  kind: FollowUpMessageKind,
  now = new Date(),
  /** Si se pasa, el constructor anota aquí si el texto llevó la lista CON PRECIOS (el hecho que se guarda al enviar). */
  salida?: SalidaDelSeguimiento,
): string {
  context = conElLocalUnico(context);
  const texto = redactarSeguimiento(context, kind, now, salida);
  return followUpNeedsStoreLinks(context, kind)
    ? `${texto}\n${context.storeLinks!.trim()}`
    : texto;
}

function redactarSeguimiento(
  context: FollowUpMessageContext,
  kind: FollowUpMessageKind,
  now: Date,
  salida?: SalidaDelSeguimiento,
): string {
  const prefix = questionPrefix(context, kind);
  const size = context.tireSize ? ` ${context.tireSize}` : "";
  // NUNCA el SKU crudo: al texto va la etiqueta legible o nada.
  const product = context.selectedProductLabel?.trim() ? ` ${context.selectedProductLabel.trim()}` : "";

  if (kind === "advisor_review") {
    const detail = context.customerCommitment
      ? `Prometió: “${context.customerCommitment}”.`
      : context.quoteNumber
        ? "Tiene una cotización pendiente."
        : `La conversación quedó en ${context.stage.replaceAll("_", " ")}.`;
    return `Revisar personalmente: ${detail} Decidir si conviene continuar la conversación o marcarla como Perdida; nunca cerrarla automáticamente.`;
  }

  // Compra a distancia: lo pendiente es el pago y el envío, que coordina el
  // asesor. Ni visita, ni local, ni día (conv 21766).
  if (context.sinVisita === "compra_a_distancia" && (kind === "in_window_first" || kind === "in_window_second")) {
    // El seguimiento NO afirma una compra: el cliente pudo pedir la cotización
    // y nada más («Quedó en marcha su compra…» se lo leyó a 21106 sin que lo
    // hubiera anunciado). Habla de SU COTIZACIÓN y ofrece al asesor para el pago
    // y el envío.
    const que = product || size ? ` de${product}${size}` : "";
    return kind === "in_window_second"
      ? `😊 Sigo atento a su cotización${que}; ${INVITACION_COMPRA_A_DISTANCIA}. 🤝`
      : `${prefix}🛞 Quedo atento a su cotización${que}; ${INVITACION_COMPRA_A_DISTANCIA}. 🤝`;
  }

  if (context.activeDiscountAmount && context.activeDiscountCondition && context.activeDiscountFinalTotal) {
    const amount = context.activeDiscountAmount.toFixed(2);
    const total = context.activeDiscountFinalTotal.toFixed(2);
    return kind === "in_window_second"
      ? `😊 Recuerde que tiene $${amount} de descuento EXTRA sobre el precio base. Este segundo descuento aplica únicamente si ${context.activeDiscountCondition}; cumpliéndolo, el total queda en $${total}. ¿Le ayudo a coordinarlo?`
      : `${prefix}✨ Tiene $${amount} de descuento EXTRA sobre el precio base. Para recibir este segundo descuento debe cumplir: ${context.activeDiscountCondition}; así el total queda en $${total}. ¿Coordinamos el siguiente paso?`;
  }

  // SPRINT 3 (9-dic): «seguimiento_venta» SIN visita ni compromiso registrados
  // no es una visita que recordar: la etapa llegó sola por el mapa de un turno
  // (108, 2979, 2210 recibieron «Sobre su visita, ¿qué día…?» sin haber dicho
  // nunca que venían). Con la política de dos seguimientos se habla de la llanta.
  if (
    context.seguimientoConPregunta && context.sinVisita !== "compra_a_distancia"
    && context.stage === "seguimiento_venta" && !context.customerCommitment && !context.visitDate
    && (kind === "in_window_first" || kind === "in_window_second")
  ) {
    const distinto = seguimientoConPreguntaDeSiNo(context, kind, context.seguimientoConPregunta);
    if (distinto) {
      if (salida) salida.conPreguntaDeSiNo = true;
      return distinto;
    }
  }

  // Fuera de cobertura sin compromiso ni día: no hay visita que recordar (3225).
  const visitaQueNoExiste = context.sinVisita === "fuera_de_cobertura" && !context.customerCommitment && !context.visitDate;
  if ((context.customerCommitment || context.stage === "seguimiento_venta") && !visitaQueNoExiste) {
    // Lo que dijo se le repite solo si es una frase suya y corta. Un audio o una
    // foto se guardan como «[El cliente mandó un audio…» y eso salió tal cual,
    // entre comillas y cortado (convs 20847 y 20686, 15-sep).
    const dicho = context.customerCommitment?.trim() ?? "";
    const citable = Boolean(dicho) && !dicho.startsWith("[") && dicho.length <= 80;
    const commitment = citable ? ` lo que me comentó: “${dicho}”` : " su visita";
    const store = context.nearestStore ? ` a ${context.nearestStore}` : "";
    const enStore = context.nearestStore ? ` en ${context.nearestStore}` : "";
    const visita = context.visitDate ?? null;
    // EL DÍA, NO LA HORA (6145, 17-oct). La hora que lleva `visit_date` casi
    // siempre es relleno (las 10:00): comparando el instante, a las 12:37 del
    // mismo día el seguimiento ya decía «no alcanzó a pasar». Se dice al día
    // siguiente; el mismo día, «le esperamos hoy».
    const yaPaso = visita ? yaPasoElDiaDeLaVisita(visita, now) : false;
    const esHoy = visita ? esElDiaDeLaVisita(visita, now) : false;

    // Quedó para un día en que el local cierra: ni «le esperamos» ni «no
    // alcanzó a pasar». Se le dice y se le pide otro día.
    if (visita && context.visitaEnDiaCerrado) {
      const cual = context.nearestStore ?? "el local";
      const cuando = cuandoVisita(visita, null);
      return yaPaso
        ? `${prefix}📅 Le debo una disculpa: el ${cuando} ${cual} estuvo cerrado. ¿Qué día le queda mejor para su visita? 😊`
        : `${prefix}📅 Le aviso que el ${cuando} ${cual} va a estar cerrado y no podremos recibirle. ¿Qué día le queda mejor para su visita? 😊`;
    }

    // Día Y local ya confirmados, y el día todavía no llega: no queda NADA que
    // preguntar. Preguntarlo igual es lo que hace que el bot parezca no haber
    // leído la conversación.
    //
    // Hasta el 26-ago estos dos mensajes ni salían: el portón «visita_agendada»
    // los cancelaba. Joaquín y Manuel decidieron lo contrario —que salgan, pero
    // CONFIRMANDO—: el primero devuelve el plan tal como quedó y abre la puerta
    // a preguntas; el segundo es el «no se olvide». Un cliente que ya dijo
    // cuándo viene no necesita que le pregunten, necesita que se lo recuerden.
    //
    // Van en «usted» como el resto del cierre: en el chat del 24-ago el bot
    // trató de usted toda la conversación y el seguimiento le salió con un «tu
    // visita» que delataba que lo escribió otra parte del sistema.
    if (visita && esHoy && context.nearestStore) {
      // «hoy» y la fecha juntos: el cliente lee «hoy» y el revisor ve el
      // mismo día que tiene registrado.
      const franja = `, ${cuandoVisita(visita, context.visitTimeLabel)}`;
      const cotizacion = context.quoteNumber
        ? " Lleve a mano su cotización para que le respeten el precio."
        : "";
      return kind === "in_window_second"
        ? `🔔 No se olvide: le esperamos *hoy*${franja}${enStore}.${cotizacion} Si necesita moverlo a otro día, dígame y lo reagendo 😊`
        : `✅ Le esperamos *hoy*${franja}${enStore}. Si tiene cualquier pregunta antes de pasar, dígame nomás 😊`;
    }
    if (visita && !yaPaso && context.nearestStore) {
      const cuando = cuandoVisita(visita, context.visitTimeLabel);
      const cotizacion = context.quoteNumber
        ? " Lleve a mano su cotización para que le respeten el precio."
        : "";
      return kind === "in_window_second"
        ? `🔔 No se olvide: le esperamos el *${cuando}*${enStore}.${cotizacion} Si necesita moverlo a otro día, dígame y lo reagendo 😊`
        : `✅ Perfecto, le esperamos el *${cuando}*${enStore}. Si tiene cualquier pregunta antes de pasar, dígame nomás 😊`;
    }

    // El día llegó y pasó sin que viniera. Aquí volver a preguntar SÍ es nuevo:
    // lo que se pide es una fecha distinta, y se dice por qué.
    if (yaPaso && visita) {
      return kind === "in_window_second"
        ? `🚗 Le esperábamos el ${cuandoVisita(visita, context.visitTimeLabel)}${enStore} y no pudimos atenderle. ¿Le reagendo para otro día? 😊`
        : `${prefix}😊 Quedamos para el ${cuandoVisita(visita, context.visitTimeLabel)}${enStore} y no alcanzó a pasar. ¿Qué día le queda mejor y lo dejo anotado?`;
    }

    // Con local y sin día, la ficha ya resolvió la mitad de la coordinación:
    // la pregunta útil es el día concreto, no volver a ofrecer «dejar lista»
    // la visita (auditoría 22–24 sep: el guardián corrigió 26/26).
    if (context.nearestStore && !visita) {
      return kind === "in_window_second"
        ? `🚗 Me quedé pendiente de${commitment}. ¿Qué día le quedaría más cómodo para coordinar${store}? 😊`
        : `${prefix}😊 Sobre${commitment}, ¿qué día le queda mejor para pasar${store}?`;
    }

    // Sin local todavía: el dato que falta es A CUÁL va, y se pregunta con los
    // dos nombres. «¿Le ayudo a dejar lista la visita?» no le pregunta nada
    // concreto (49 de 49 corregidas, 13–19 oct) y «¿qué día…?» sin local salta
    // un paso (34 de 56).
    const locales = (context.storeNames ?? []).filter(Boolean);
    if (!context.nearestStore && locales.length >= 2 && !context.sinVisita) {
      const opciones = `${locales.slice(0, -1).map((l) => `*${l}*`).join(", ")} o *${locales[locales.length - 1]}*`;
      const sobre = citable ? `Sobre${commitment}: ` : "";
      return kind === "in_window_second"
        ? `🚗 Me quedé pendiente de${commitment}: ¿le queda mejor ${opciones}? 😊`
        : `${prefix}😊 ${sobre}¿a cuál local le queda mejor pasar, ${opciones}?`.replace("😊 ¿a", "😊 ¿A");
    }

    // Dijo que viene pero sin día exacto («esta semana»), o falta el local.
    return kind === "in_window_second"
      ? `🚗 Me quedé pendiente de${commitment}. ¿Qué día le quedaría más cómodo para coordinar${store}? 😊`
      : `${prefix}😊 Sobre${commitment}, ¿le ayudo a dejar lista la visita${store}?`;
  }

  // Sprint 4: Competimotor, con lámina o cotización a la vista y sin visita
  // registrada (esa rama va arriba y confirma). Lo demás —pedir la medida— queda igual.
  if (
    context.seguimientoConPregunta && context.sinVisita !== "compra_a_distancia"
    && (kind === "in_window_first" || kind === "in_window_second")
    && (context.stage === "cotizacion_enviada" || Boolean(context.quoteNumber)
      || (context.optionsCount ?? 0) > 0 || Boolean(context.selectedProductCode))
  ) {
    const distinto = seguimientoConPreguntaDeSiNo(context, kind, context.seguimientoConPregunta);
    if (distinto) {
      if (salida) salida.conPreguntaDeSiNo = true;
      return distinto;
    }
  }

  if (context.stage === "cotizacion_enviada") {
    // El número no se le escribe al cliente (26-ago): `quoteNumber` sigue
    // siendo la señal de que HAY cotización, no un texto para mostrarle.
    const quote = "";
    return kind === "in_window_second"
      ? `🛞 Solo quería saber qué le pareció la opción${product || size} de la cotización${quote}. ¿Hay algo que quiera revisar antes de decidir? 😊`
      : `${prefix}📄 ¿Qué le pareció la cotización${quote}${size}? Si desea, revisamos juntos cualquier duda para que elija tranquilo 😊`;
  }

  // El cliente ya eligió (contestó el menú o nombró la llanta): lo único que
  // cabe es avanzar con ESA, no volver al menú. Vale para «eligiendo» y para
  // «medida confirmada», que es donde quedan los que contestaron el menú y no
  // recibieron cotización.
  const yaEligio = context.preferenceAnswered && (context.stage === "seleccionando" || context.stage === "medida_confirmada" || Boolean(context.selectedProductCode));
  if (yaEligio) {
    const laElegida = product ? `la${product}` : "la opción que eligió";
    return kind === "in_window_second"
      ? `😊 Quedé pendiente de ${laElegida}${size}. ¿Le dejo lista la cotización, o prefiere ver otra opción?`
      : `${prefix}🛞 ¿Avanzamos con ${laElegida}${size}? Si le sirve, ¿se la cotizo? 😊`;
  }

  // Con UNA sola llanta en pantalla no hay nada que elegir ni comparar, esté la
  // etapa donde esté (corrida 3: la plantilla de medida_confirmada preguntaba
  // «¿le ayudo a elegir?» sobre una lista de uno).
  // LA LÁMINA YA SALIÓ: el hecho manda sobre la etapa (familia 6, 19-oct). La
  // ficha suele quedar en «nuevo» o «medida confirmada» aunque la pieza de
  // opciones ya esté en el chat, y por eso el seguimiento ofrecía mandarla
  // otra vez (175 borradores en 98 chats; 29752). Con pieza enviada, lo único
  // que cabe es preguntar cuál le cotiza.
  const laminaEnviada = (context.optionsCount ?? 0) > 0;
  // La lámina de EQUIVALENTES no es «de su medida» (29752: pidió 195/85R16 y
  // se le mostraron 215/75R16). Nombrarla con la medida pedida es lo que el
  // Guardián corregía como contradicción.
  const deLaLamina = context.optionsEquivalentes ? " equivalentes" : size;
  const deLaUnica = context.optionsEquivalentes ? " (equivalente de su aro)" : size;
  const enSuMedida = context.optionsEquivalentes
    ? "Es la equivalente que tengo para su aro"
    : "Es la que tengo disponible en su medida";
  if (context.optionsCount === 1 && (laminaEnviada || context.stage === "seleccionando" || context.stage === "medida_confirmada" || context.selectedProductCode)) {
    if (context.customerAskedPrice) return seguimientoDeUnicaConPrecio(kind, prefix, product, size, context.selectedQuantity ?? null);
    return kind === "in_window_second"
      ? `😊 ¿Cómo vio la opción${product}${deLaUnica}? Si le sirve, ¿se la cotizo?`
      : `${prefix}🛞 ¿Cómo vio la opción${product}${deLaUnica}? ${enSuMedida}; si le sirve, ¿se la cotizo? 😊`;
  }

  if (laminaEnviada || context.stage === "seleccionando" || context.selectedProductCode) {
    const opciones = context.optionsCount ?? null;
    if (opciones === 1) {
      return kind === "in_window_second"
        ? `😊 ¿Cómo vio la opción${product}${deLaUnica}? Si le sirve, ¿se la cotizo?`
        : `${prefix}🛞 ¿Cómo vio la opción${product}${deLaUnica}? ${enSuMedida}; si le sirve, ¿se la cotizo? 😊`;
    }
    // NUNCA se le pregunta qué prioriza (ni «cuál le gustó más… si me cuenta qué
    // prioriza»): quien ya vio la lámina necesita los números, no un criterio.
    const cuantas = opciones !== null && opciones >= 2 ? Math.min(opciones, 3) : 3;
    const lista = context.optionsList;
    if (lista && lista.lista.length >= 2) {
      const bloque = lista.lista.map((l) => lineaDeLista(l, lista.cantidad)).join("\n");
      const pregunta = preguntaDeLaLista(lista.lista.length);
      if (salida) salida.conLista = true;
      // Si algún precio ya no es el que el cliente vio (la promo cambió, el
      // catálogo se movió), NO se dice «que le mostré»: sube o baja el número y
      // se afirmaría que es el de la lámina.
      if (context.preciosDeHoy) {
        return kind === "in_window_second"
          ? `😊 Le dejo otra vez las opciones${deLaLamina}, con los precios de hoy:\n${bloque}\n${pregunta}`
          : `${prefix}🛞 Con los precios de hoy, sus opciones${deLaLamina}:\n${bloque}\n${pregunta}`;
      }
      return kind === "in_window_second"
        ? `😊 Le dejo otra vez las opciones${deLaLamina}:\n${bloque}\n${pregunta}`
        : `${prefix}🛞 Estas son las opciones${deLaLamina} que le mostré:\n${bloque}\n${pregunta}`;
    }
    const comparar = opciones !== null && opciones > 2
      ? "compararla con las otras opciones"
      : "compararla con la otra opción";
    // Sin precios fiables (o con la lista ya enviada en un seguimiento anterior)
    // se NOMBRAN las opciones, en el orden que el cliente leyó, sin decir un número.
    const nombres = context.optionsNames && context.optionsNames.length >= 2
      ? context.optionsNames.map((nombre, i) => `${i + 1} · ${nombre}`).join("\n")
      : null;
    if (nombres) {
      const pregunta = preguntaDeLaLista(context.optionsNames!.length);
      return kind === "in_window_second"
        ? `😊 Sigo pendiente de las opciones${deLaLamina}:\n${nombres}\n${pregunta}`
        : `${prefix}🛞 Ya le mostré las opciones${deLaLamina}:\n${nombres}\n${pregunta}`;
    }
    if (kind === "in_window_second") return `😊 De las opciones que vimos${deLaLamina}, ${preguntaDeLaLista(cuantas)}`;
    // Sin una llanta elegida no hay «la opción» de la que hablar: la pregunta
    // es cuál le cotiza, y deja el hecho de oferta «menú» (sprint 1).
    return product
      ? `${prefix}🛞 ¿Cómo vio la opción${product}${deLaLamina}? También puedo ayudarle a ${comparar} 😊`
      : `${prefix}🛞 Ya le mostré las opciones${deLaLamina}. ${preguntaDeLaLista(cuantas)}`;
  }

  // La medida guardada manda sobre una etapa atrasada: muchas fichas quedan en
  // «nuevo» aunque tire_size ya esté (convs 21967, 22111, 22559, 22809).
  if (context.tireSize && context.juegoEnSuMedida === false) {
    // Aro de camión (17.5, 22.5): no hay equivalente de su aro que ofrecer, el
    // caso ya lo tiene el asesor (Mundillantas 1581: «puedo revisarle una equivalente»).
    if (aroDeLaEtiqueta(context.tireSize)?.includes(".")) {
      return kind === "in_window_second"
        ? `😊 Su medida${size} sigue con el asesor para conseguírsela. ¿Para cuándo la necesita?`
        : `${prefix}🛞 Un asesor le está buscando su medida${size} y le confirma por aquí. ¿Para cuándo la necesita?`;
    }
    // Lo mismo que el bot ya le dijo en el turno: en su medida no alcanza para
    // el juego, y lo que sí hay es una equivalente del aro (28783).
    return kind === "in_window_second"
      ? `😊 Para su medida${size} puedo revisarle una equivalente de su aro que alcance para el juego. ¿Se la busco?`
      : `${prefix}🛞 En su medida${size} no me alcanza para el juego completo por ahora. ¿Le reviso una equivalente de su aro, con precios?`;
  }
  if (context.tireSize) {
    return kind === "in_window_second"
      ? `😊 Ya con la medida${size} estamos cerca. ¿Le mando las opciones que tengo en su medida?`
      : `${prefix}🛞 Ya tengo su medida${size}. ¿Le mando las opciones que tengo en su medida, con sus precios?`;
  }

  // Conv 22549: si ya dijo que no tiene la numeración, insistir con la misma
  // pregunta no crea información. Se ofrece la otra vía real: vehículo/foto.
  if (context.customerHasNoTireSize) {
    return kind === "in_window_second"
      ? "😊 Si me dice marca, modelo y año del vehículo, le ayudo a ubicar opciones compatibles. También puede enviarme una foto del costado cuando la tenga."
      : `${prefix}🚙 No se preocupe: dígame marca, modelo y año del vehículo, o envíeme una foto del costado cuando pueda, y avanzamos por ahí.`;
  }

  return kind === "in_window_second"
    ? "😊 Solo me falta la medida de la llanta para ayudarle bien. ¿Me la comparte cuando pueda?"
    // Sin 👋: dentro de una conversación viva es un saludo de más, y el
    // Guardián lo corregía por eso solo (46 de 86, 13–19 oct).
    : `${prefix}🛞 Para recomendarle opciones reales, ¿me confirma la medida que aparece en el costado de su llanta?`;
}
