import { business } from "../config.js";
import { lineaDePromocionDePrecio } from "../domain/preciosEspeciales.js";
import { negocio, plazoDeFabricaEnTexto, sinPendiente, textosDelSeguro } from "../negocio/index.js";
import { CIERRE_COTIZAR } from "../domain/preguntasProhibidas.js";
import { fraseDeAhorro, type AhorroDeLaCotizacion } from "../domain/ahorro.js";
import { etiquetaDePromocion, modoDelCodigo, paresEnPalabras, type ModoPromocion } from "../domain/promocion.js";
import { cuentaDeSegundaLlanta, precioDeLaLinea, precioDeLaOpcionGuardada, segundaGuardadaVigente, type SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";
import { localAtiendeALaHora, piecesConfigEnMemoria, storeHoursEnMemoria } from "./settings.js";
import { PREGUNTA_CUAL_DE_ESAS } from "../domain/medidasDelVehiculo.js";
import { CIERRE_PIDE_MEDIDA_SIN_VEHICULO } from "../domain/aperturaCorta.js";
import { ETIQUETA_DEL_ESCALON } from "../domain/salesIntent.js";
import { preguntaDeEquivalente } from "../domain/equivalentePendiente.js";
import { rellenar } from "../domain/neumo.js";
import { textoDeNeumo } from "../domain/neumoPlan.js";
import { PREGUNTA_DE_LOCAL, hayQueElegirLocal } from "../domain/storeSelection.js";
import type { CatalogItem } from "../domain/catalog.js";
import { getTirePatternProfile } from "../domain/tireKnowledge.js";
import { listaDeLaPieza, textoDeLaLista, type LineaDeLista } from "../domain/listaDeOpciones.js";

export interface CatalogQuoteSelection {
  product: CatalogItem;
  quantity: number;
}

export type CustomerMessageStyle = "comparison" | "customer";

/**
 * Separador de bloques. El agente y las tools lo emiten; index.ts lo convierte
 * en varios mensajes cortos seguidos, que es como escribe un vendedor humano.
 */
export const BLOCK_SEPARATOR = "\n\n---\n\n";

/** Tope de bloques por turno: más que esto se lee como spam. */
export const MAX_BLOCKS = 4;

/** Une bloques descartando los vacíos y respetando el tope. */
export function composeBlocks(...blocks: (string | null | undefined)[]): string {
  return blocks
    .map((block) => block?.trim() ?? "")
    .filter(Boolean)
    .slice(0, MAX_BLOCKS)
    .join(BLOCK_SEPARATOR);
}

/**
 * Parte una respuesta en los mensajes que se van a enviar.
 * Tolerante con el modelo: acepta 3 o más guiones y espacios alrededor.
 */
export function splitBlocks(reply: string): string[] {
  // También al inicio o al final: un «---» suelto no es un mensaje.
  return reply
    .split(/(?:^|\n)\s*-{3,}\s*(?:\n|$)/)
    .map((block) => aWhatsApp(block.trim()))
    .filter(Boolean)
    .slice(0, MAX_BLOCKS);
}

/**
 * Negrita de Markdown → negrita de WhatsApp.
 *
 * El prompt pide `*texto*`, pero el modelo se escapa a `**texto**` cada tantos
 * mensajes y WhatsApp lo muestra con los asteriscos a la vista. Se corrige aquí
 * y no con más instrucciones: una regla determinista no falla el 3 % de las
 * veces. También cae `__texto__`, que WhatsApp tampoco entiende.
 */
export function aWhatsApp(texto: string): string {
  return texto
    .replace(/\*\*([^*\n]+)\*\*/g, "*$1*")
    .replace(/__([^_\n]+)__/g, "*$1*");
}

/* ------------------------------------------------------------------ *
 * Captions — la imagen ES el mensaje.
 *
 * La pieza visual ya lleva marca, diseño, medida, precio tachado, precio de
 * hoy, índice de carga, disponibilidad y garantías. Repetir todo eso en texto
 * es el muro que el cliente reportó que nadie lee. El caption solo aporta lo
 * que la imagen no puede.
 * ------------------------------------------------------------------ */

/**
 * Cierre de las opciones. Antes aquí iba un bloque «Yo iría por la X porque…»
 * ANTES de la imagen, y el turno cerraba con «¿Cuál le llama más la atención?».
 *
 * Joaquín lo mandó a quitar el 6-ago viendo la conversación real: con el
 * preámbulo, la imagen, el INCLUYE y la pregunta, la cadena se volvía tan larga
 * que «los mijines ya no leen» — y la recomendación, que es lo que más pesa, se
 * perdía en el muro. Ahora la recomendación no se adelanta: se OFRECE. El bot
 * la tiene lista (`recomendado` + `motivo` de preparar_opciones) y la da en una
 * frase solo si el cliente dice que sí, cuando ya está mirando la pieza.
 *
 * El 25-ago Joaquín pidió cambiar el ofrecimiento genérico («¿Necesita alguna
 * recomendación?») por la pregunta de PREFERENCIA: mejor precio / equilibrada /
 * premium. La pregunta abierta invitaba un «sí» que no decía nada; la de tres
 * escalones devuelve una respuesta con la que se cierra al siguiente turno.
 * El texto es el que JOAQUÍN mandó (reenviado el 25-ago por WhatsApp), casi
 * verbatim — solo se le quitó el «Buenos días» porque va pegado a la pieza,
 * no abriendo conversación. Menú numerado a propósito: invita a contestar
 * «1», «2» o «3», y `respuestaDePreferencia` entiende esas respuestas.
 */
const DESCRIPCION_DEL_MENU = {
  precio: "la más conveniente de precio",
  equilibrada: "la que mejor balancea precio y rendimiento",
  premium: "la de máxima calidad y durabilidad",
} as const;

/** La etiqueta la pone `ETIQUETA_DEL_ESCALON`: la comparten menú y botones. */
const OPCION_DEL_MENU = {
  precio: `*${ETIQUETA_DEL_ESCALON.precio}* — ${DESCRIPCION_DEL_MENU.precio}`,
  equilibrada: `*${ETIQUETA_DEL_ESCALON.equilibrada}* — ${DESCRIPCION_DEL_MENU.equilibrada}`,
  premium: `*${ETIQUETA_DEL_ESCALON.premium}* — ${DESCRIPCION_DEL_MENU.premium}`,
} as const;

/**
 * El menú OFRECE SOLO LO QUE HAY.
 *
 * Era texto fijo con tres escalones, y la pieza no siempre trae tres: los
 * escalones se reparten por precio y con dos opciones el del medio queda en
 * `null` (`escalonesDeOpciones`). El 27-ago (conv 3) la pieza salió con dos
 * KENDA —premium y económica—, el menú igual ofreció «2) Equilibrio», el
 * cliente escribió «equilibro» y el bot tuvo que contestarle que «la opción de
 * equilibrio no quedó disponible en esta pieza». Ofrecerle algo que no se puede
 * entregar es peor que ofrecer dos cosas.
 *
 * La numeración se rehace sobre lo que queda, para que «1», «2» sigan
 * señalando lo que el cliente ve.
 */
export function menuDePreferencia(disponibles: readonly ("precio" | "equilibrada" | "premium")[]): string[] {
  const orden = (["precio", "equilibrada", "premium"] as const).filter((k) => disponibles.includes(k));
  return [
    "Para afinarle la recomendación sobre las opciones que le envié, dígame una sola cosa: ¿qué prioriza usted?",
    "",
    ...orden.map((k, i) => `${i + 1}) ${OPCION_DEL_MENU[k]}`),
    "",
  ];
}

const MENU_PREFERENCIA = menuDePreferencia(["precio", "equilibrada", "premium"]);

export const PREGUNTA_PREFERENCIA = [
  ...MENU_PREFERENCIA,
  "Con eso le dejo la opción exacta para su medida.",
].join("\n");

/**
 * El mismo menú, pero SIN prometer «su medida».
 *
 * El cierre de Joaquín termina en «la opción exacta para su medida» — perfecto
 * cuando las opciones son de su medida, y una contradicción cuando son
 * equivalentes. El guardián lo cazó el mismo día del deploy (26-ago, casos
 * 190/50R15 y 245/50R18): «el borrador cierra diciendo "la opción exacta para
 * su medida", pero la herramienta indica que no hay disponibilidad exacta».
 * Dos frases arriba el mensaje ya avisó que son equivalentes; prometer lo
 * contrario al pie lo desmiente. Con equivalentes se promete la mejor DE
 * ESTAS, que es lo que de verdad se puede cumplir.
 */
export const PREGUNTA_PREFERENCIA_EQUIVALENTES = [
  ...MENU_PREFERENCIA,
  "Con eso le digo cuál de estas le conviene más.",
].join("\n");

/**
 * El cierre del turno de opciones — la pregunta, o la recomendación ya dada.
 *
 * La regla de Joaquín (ofrecer y no adelantar) vale cuando el cliente todavía
 * no ha preguntado nada: ahí la cadena corta gana. Pero el informe del guardián
 * del 15-ago mostró el reverso — convs 6559, 6505, 6507 y 6525: el cliente
 * escribió «a cómo salen» o «cuál me recomienda», el bot mandó la pieza y
 * cerró preguntándole si necesitaba una recomendación. Ese turno no acorta
 * nada: le devuelve al cliente su propia pregunta, y es la categoría de
 * hallazgo más frecuente del guardián («ignora la pregunta», 16 en 7 días).
 *
 * Así que la recomendación se OFRECE por defecto y se ENTREGA cuando ya la
 * pidieron explícitamente (recomendación, uso, preferencia o cotización con
 * todas sus letras). Preguntar el precio YA NO la entrega (Manuel, 1-sep,
 * conv 13615): la pieza de opciones trae los precios de los tres escalones,
 * así que el «¿a cómo?» queda respondido por la pieza misma y el turno cierra
 * con el menú de preferencia — la cotización sale cuando el cliente elige.
 *
 * Y se entrega CON PRECIO. La familia más grande del guardián (23 correcciones
 * en la semana del 14-ago) era esta: el cliente preguntó «a cómo», el turno
 * respondía la recomendación sin número, y el guardián tenía que reescribirla
 * con el precio que la herramienta ya había devuelto. La regla dura prohíbe la
 * LISTA numerada de precios, no responder un precio preguntado: un precio, el
 * de la recomendada, en la misma frase.
 */
/**
 * Cierre de la pieza de opciones cuando la medida salió del vehículo o del
 * aro. No hay menú: lo que falta no es elegir, es confirmar que entran.
 */
export const CIERRE_PIDE_MEDIDA =
  "Estas son las que más se usan en su vehículo, pero para cotizarle con seguridad necesito la medida exacta. ¿Me escribe la que dice el filo de la llanta (ej. 225/65R17), o me manda una foto del costado? 📸";

/**
 * « — <precio>» de la línea que el cierre nombra: la cuenta con Black Friday
 * en Falken/Kenda, el «$P c/u con IVA» en lo demás. Vacío sin precio.
 */
function precioDicho(input: { precioConIva?: number | null; marca?: string | null; listaConIva?: number | null; cantidad?: number }): string {
  if (!input.precioConIva) return "";
  const { texto } = precioDeLaLinea(politica.promocionDeTemporada, input.marca, input.cantidad ?? 4,
    { hoyConIva: input.precioConIva, listaConIva: input.listaConIva });
  return ` — ${texto}`;
}

export function buildCierreOpciones(input: {
  entregarRecomendacion: boolean;
  recomendacion: string;
  motivo: string;
  /** Precio unitario con IVA de la recomendada; null si no vino de la herramienta. */
  precioConIva?: number | null;
  /**
   * Con la marca, el precio de lista y la cantidad, el precio se dice con
   * `precioDeLaLinea`: en Falken/Kenda con Black Friday es la cuenta, no un
   * «c/u». Sin ellos (o sin promo) es el «$P c/u con IVA» de siempre.
   */
  marca?: string | null;
  listaConIva?: number | null;
  cantidad?: number;
  /** Alguna opción NO es de la medida pedida: no se promete «su medida». */
  hayEquivalentes?: boolean;
  /**
   * Los escalones que la pieza SÍ trae. Con menos de tres, el menú ofrece solo
   * esos; con uno solo no hay menú que valga y se entrega esa opción.
   */
  escalonesDisponibles?: readonly ("precio" | "equilibrada" | "premium")[];
  /**
   * La recomendada es de OTRA medida que la pedida (conv 13635, 1-sep): se
   * entrega igual, pero el cierre no es «yo iría por…» a secas sino esa frase
   * MÁS la pregunta de consentimiento en su propio mensaje. `medida` es la de
   * la recomendada. Ver domain/equivalentePendiente.ts.
   */
  equivalentePendiente?: { medida: string | null };
  /**
   * La medida de estas opciones la dedujo el bot (por vehículo o por aro) y el
   * cliente no la confirmó: el cierre pide la medida en vez del menú, porque
   * sin ella no se cotiza (Manuel, 1-sep, conv 13862: Suzuki SZ 2016).
   */
  pedirMedida?: boolean;
  /**
   * Sprint 3 (F-04): ¿el cliente dijo su vehículo? Con `politica.aperturaCorta`
   * y `false`, el cierre que pide la medida no dice «Estas son las que más se
   * usan en su vehículo» (1063, 1112, 1283, 1437). Sin la política, nada cambia.
   */
  vehiculoDicho?: boolean;
  /**
   * «Su Hyundai Tucson 2021 puede llevar…» (`domain/medidasDelVehiculo.ts`): sabiendo
   * las medidas del carro, el cierre las dice y pide confirmar cuál (24-dic-2026). Va
   * desde el borrador: cuando faltaba, el Guardián tenía que reescribirlo y se pasaba
   * de sus 20 s.
   */
  medidasDeSuVehiculo?: string | null;
  /**
   * No se encontró la medida de su vehículo y lo que se muestra es una muestra del
   * stock o del aro: decir «las que más se usan en su vehículo» sería inventarlo.
   */
  vehiculoSinDato?: boolean;
  /**
   * El cliente pidió recomendación o contó su uso, pero no pidió la cotización
   * ni eligió del menú: se le entrega la recomendación y se le OFRECE cotizar
   * (Manuel, 1-sep). Un «sí» a esa oferta es lo que la autoriza al turno
   * siguiente.
   */
  ofrecerCotizar?: boolean;
  /**
   * Las dos o tres opciones con su precio y el total del juego. Con ella, el
   * cierre SIN recomendación deja de ser el menú «¿qué prioriza?» y es la lista
   * escrita más «¿Le cotizo la 1, la 2 o la 3?»: quien preguntó el precio lo ve
   * y elige por número, en vez de contestar un criterio (familia «nunca vio un
   * precio escrito», ~25 chats, caso +593 99 571 0785).
   */
  lista?: { lista: readonly LineaDeLista[]; cantidad: number } | null;
  /** Sprint 2 (Competimotor): el bloque *INCLUYE*, que va dentro de la lista, antes de la pregunta. */
  incluye?: string | null;
}): string {
  if (input.pedirMedida) {
    const cierre = input.medidasDeSuVehiculo
      ? `${input.medidasDeSuVehiculo} ${PREGUNTA_CUAL_DE_ESAS}`
      : input.vehiculoSinDato || (politica.aperturaCorta && input.vehiculoDicho === false)
      ? CIERRE_PIDE_MEDIDA_SIN_VEHICULO
      : CIERRE_PIDE_MEDIDA;
    if (!input.entregarRecomendacion) return cierre;
    const motivo = input.motivo.trim().replace(/[.\s]+$/, "");
    const precio = precioDicho(input);
    return `Yo iría por la *${input.recomendacion}*${precio}: ${motivo}.\n${cierre}`;
  }
  if (!input.entregarRecomendacion) {
    const hay = input.escalonesDisponibles ?? ["precio", "equilibrada", "premium"];
    // Con una sola opción no se pregunta nada: preguntar «¿qué prioriza?» sobre
    // una lista de uno es una pregunta sin respuesta posible. Se entrega.
    if (hay.length <= 1) {
      const precio = precioDicho(input);
      return `Es la única que tengo para lo que me pidió: *${input.recomendacion}*${precio}. ¿Se la cotizo? 😊`;
    }
    if (input.lista) return textoDeLaLista(input.lista.lista, input.lista.cantidad, input.incluye);
    const cierre = input.hayEquivalentes
      ? "Con eso le digo cuál de estas le conviene más."
      : "Con eso le dejo la opción exacta para su medida.";
    return [...menuDePreferencia(hay), cierre].join("\n");
  }
  const motivo = input.motivo.trim().replace(/[.\s]+$/, "");
  const precio = precioDicho(input);
  // NO SE PIDE PERMISO PARA COTIZAR (Manuel, 31-ago-2026, viendo su propia
  // prueba en vivo: «no debería preguntar eso, sino… automáticamente cotizarle
  // las 4»). Cuando el cliente ya pidió precio, pidió recomendación, contó su
  // uso o eligió del menú, preguntar «¿le cotizo?» gasta un turno para llegar
  // a la misma respuesta — la política de herramientas del corpus ya permite
  // el juego de 4 como propuesta con producto vigente.
  //
  // El texto NO promete la cotización: la manda `generar_cotizacion` en este
  // mismo turno (la orden va en `regla` y la obligación la fuerza `agent.ts`).
  // Prometerla aquí sería la familia «dijo que hizo algo que no hizo» si la
  // herramienta se bloquea — el cliente igual se queda con la recomendación.
  const recomendada = `Yo iría por la *${input.recomendacion}*${precio}: ${motivo}.`;
  // La excepción, y es la única: una EQUIVALENTE sí pide permiso, porque es
  // otra medida. La pregunta va sola en su mensaje para que el «ok» que le
  // siga sea inequívoco (antes cerraba «…si acepta esa equivalente», sin
  // preguntar, y el «Ok» del cliente se perdió — conv 13635).
  if (input.equivalentePendiente) {
    return `${recomendada}${BLOCK_SEPARATOR}${preguntaDeEquivalente({
      recomendacion: input.recomendacion,
      medida: input.equivalentePendiente.medida,
    })}`;
  }
  // UNA SOLA OPCIÓN Y EL PRECIO YA PEDIDO: se dice que es la única y la
  // cotización sale en este turno, sin pregunta (conv +593 99 842 8277, 25 y
  // 27-sep). No hay «yo iría por»: no hay entre qué. Ver domain/cotizarLaUnica.ts.
  if (!input.ofrecerCotizar && (input.escalonesDisponibles?.length ?? 3) <= 1) {
    return `Es la única que tengo para lo que me pidió: *${input.recomendacion}*${precio}.`;
  }
  if (input.ofrecerCotizar) {
    // «¿Se la cotizo?» y no «¿Le cotizo el juego de 4 llantas?»: esa segunda
    // la borra `sin_preguntas_prohibidas` desde el 31-ago (pide permiso por la
    // cantidad) y la recomendación salía sin ningún paso siguiente — el «Sí»
    // del cliente no tenía a qué pegarse (simulador, 21-sep, guion de la conv
    // 21826). «¿Se la cotizo?» es la pregunta legítima, la reconoce
    // `OFRECIO_COTIZAR` y el guardián la conserva.
    return `${recomendada} ¿Se la cotizo? 😊`;
  }
  return recomendada;
}

/**
 * La pregunta por el día de la visita. Cierra los dos momentos en los que el
 * cliente ya tiene todo para decidir: cuando recibe la cotización y cuando ya
 * sabe a qué local ir.
 *
 * Por qué se pregunta la fecha y no solo "¿le interesa?": un "sí" no se puede
 * agendar ni recordar, un día sí. Es además el único dato que convierte la
 * última columna del kanban en una lista de trabajo — sin él, "Seguimiento
 * hasta venta" es un montón de tarjetas sin nada que hacer hoy.
 *
 * El motivo SIEMPRE es el descuento, y siempre es verdad: la cotización sale
 * con el precio rebajado y su número es lo que el local exige para respetarlo,
 * así que avisar al asesor es literalmente lo que hace que se lo apliquen. Lo
 * que cambia según el caso es CUÁL descuento — el extra autorizado por un
 * asesor cuando existe, el de la propia cotización cuando no. Lo que sigue
 * prohibido es inventar un descuento extra que nadie autorizó.
 */
export function buildVisitDayQuestion(conDescuentoAutorizado: boolean, conCotizacion = true): string {
  if (conDescuentoAutorizado) {
    return "¿Qué día podría pasar? Le aviso al asesor y le dejo anotado su descuento extra para que se lo respeten apenas llegue. 📅";
  }
  // Sin cotización no hay «número de cotización» ni descuento que prometer:
  // el guardián corrigió exactamente esa promesa vacía (numero_venta: null).
  return conCotizacion
    ? "¿Qué día podría pasar? Le aviso al asesor con su número de cotización para que le apliquen el descuento cuando llegue. 📅"
    : "¿Qué día podría pasar? Le aviso al asesor para que le atienda apenas llegue. 📅";
}

/**
 * Los dos datos que cierran la cotización: qué día viene y a cuál local.
 *
 * Van juntos y en una sola pregunta porque son la misma decisión del cliente y
 * porque el asesor no puede hacer nada con uno solo: una fecha sin local no se
 * le puede avisar a nadie, y un local sin fecha no entra en la agenda de nadie.
 * Después de mandar la cotización, conseguir estos dos datos ES el objetivo del
 * bot — no un cierre de cortesía.
 *
 * Y la pregunta viaja con los mapas pegados (Joaquín, 25-ago). Preguntarle a
 * alguien «¿Cumbayá o Quito Sur?» sin decirle dónde queda cada uno es pedirle
 * que elija a ciegas: el propio Manuel recibió esta pregunta pelada y tuvo que
 * pedir la ubicación aparte. Los links van DESPUÉS de la pregunta y en el MISMO
 * bloque, no como mensaje suelto, por dos razones: se lee «te pregunto esto,
 * aquí están las dos opciones», y el mensaje que queda como último saliente
 * contiene a la vez la pregunta por el día y los dos nombres de local — que es
 * lo que `preguntamosElDia` y `preguntamosElLocal` necesitan ver para entender
 * un «al sur por favor el viernes» en el turno siguiente.
 */
export function buildVisitPlanQuestion(input: {
  conDescuentoAutorizado: boolean;
  locales: readonly string[];
  /**
   * Local ya registrado en la conversación (nearest_store). Cuando existe, la
   * pregunta es SOLO por el día: volver a ofrecer «¿Cumbayá o Quito Sur?» a
   * quien ya eligió es la re-pregunta que el Ángel Guardián corrigió 4 veces
   * el 15-ago (convs 6275 y 6375) — y este texto salía fijo de aquí, no del
   * modelo, así que se arregla aquí.
   */
  localElegido?: string | null;
  /**
   * ¿Hay una cotización viva? El motivo que damos es el descuento de esa
   * cotización, así que sin cotización esa frase promete algo que no existe:
   * quien pregunta la ubicación antes de cotizar recibe la pregunta pelada.
   */
  conCotizacion?: boolean;
  /**
   * Apágalo cuando quien llama ya compuso el bloque de mapas por su cuenta
   * (`ubicacion_locales` los pone arriba, porque ahí el mapa ES la respuesta).
   * Nadie más debería apagarlo: sin links la pregunta vuelve a ser la de antes.
   */
  enlaces?: boolean;
  /**
   * El ahorro de la cotización viva. Cuando está, el motivo deja de ser «le
   * aplican el descuento» —abstracto— y pasa a ser la cifra: «*25 %* de
   * descuento, *$277.44* menos». Pedido por Joaquín el 26-ago: el número de
   * plata es lo que hace que contesten. Ver `domain/ahorro.ts`.
   */
  ahorro?: AhorroDeLaCotizacion | null;
  /** «Ahora», para las pruebas del horario (Sprint 2). Por defecto, el reloj. */
  ahora?: Date;
}): string {
  // Neumo solo toca el motivo del caso normal: con un descuento extra autorizado
  // o sin cotización, lo que se dice es una condición del negocio.
  const motivoProbado = input.localElegido && hayQueElegirLocal && !input.conDescuentoAutorizado && input.conCotizacion !== false
    ? textoDeNeumo("motivo_dia") : null;
  const motivo = motivoProbado !== null
    ? ` ${rellenar(motivoProbado, { ahorro: input.ahorro ? fraseDeAhorro({ ...input.ahorro, modo: input.ahorro.modo ?? "porcentaje" }) : null })}`.trimEnd()
    : input.conDescuentoAutorizado
    ? " Con ese dato le aviso al asesor y le dejo anotado su descuento extra para que se lo respeten apenas llegue."
    : input.conCotizacion === false
      ? " Con ese dato le aviso al asesor para que le atienda apenas llegue."
      : input.ahorro
        ? ` Con ese dato le aviso al asesor y le dejan lista su cotización con ${fraseDeAhorro({ ...input.ahorro, modo: input.ahorro.modo ?? "porcentaje" })}.`
        : politica.cotizacionConDescuento
          ? " Con ese dato le aviso al asesor y le aplican el descuento de su cotización apenas llegue."
          : " Con ese dato le aviso al asesor y le tienen lista su cotización apenas llegue.";
  // Sprint 2 (Competimotor, auditoría 26-nov, F-02/F-03): la pregunta con dos
  // salidas del asesor que sí cerró (chat 469: «Desea que le agende una cita o el
  // día de hoy puede acercarse?»), con la ubicación en el mismo turno y SIN «N %
  // de descuento ya aplicado, $X menos»: el cliente nunca vio el precio de antes
  // (1403) y lo leyó como un descuento más por venir (639, «haciendo todo
  // descuento, en cuánto me llega?»). La promo, si la hay, ya va en la pieza.
  if (!hayQueElegirLocal && politica.ventaConDosPrecios === true && !input.conDescuentoAutorizado && input.conCotizacion !== false) {
    return composeBlocks(
      input.enlaces === false ? null : ubicacionDelLocalUnico(),
      preguntaHoyOCita(input.ahora ?? new Date()),
    );
  }
  // UN SOLO LOCAL: no hay a cuál ir. Se muestra el local y se pregunta el día
  // (Manuel, 18-nov, Competimotor). Regla del perfil, no del nombre del negocio.
  if (!hayQueElegirLocal) {
    return composeBlocks(
      input.enlaces === false ? null : ubicacionDelLocalUnico(),
      `${PREGUNTA_DEL_DIA_LOCAL_UNICO}${motivo} 📅`,
    );
  }
  // Con local elegido va SOLO su mapa: el otro link es ruido y reabre una
  // decisión ya tomada. Sin local elegido van los dos, que es la pregunta.
  const mapas = input.enlaces === false
    ? ""
    : buildStoreLinksBlock(input.localElegido, { soloDestacado: Boolean(input.localElegido) });
  const conMapas = (pregunta: string) => (mapas ? `${pregunta}\n${mapas}` : pregunta);
  if (input.localElegido) {
    return conMapas(`¿Qué día cree que puede pasar por *${input.localElegido}*?${motivo} 📅`);
  }
  // Los locales que de verdad hay, no los dos primeros: el `slice(0, 2)` que
  // estaba acá le habría escondido el tercero a un negocio con tres.
  const opciones = input.locales.length ? ` ¿${input.locales.join(" o ")}?` : "";
  return conMapas(
    `¿Qué día puede pasar y a cuál local?${opciones}${motivo.replace(" Con ese dato ", " Con esos dos datos ")} 📅`,
  );
}

/**
 * La pregunta de la visita cuando el negocio tiene UN solo local: no hay «¿a
 * cuál local?», solo el día. Con el tono de siempre del bot («¿Qué día cree
 * que puede pasar…?»). `preguntaElDia` la reconoce, así que el «el viernes» que
 * conteste queda registrado como su visita.
 */
export const PREGUNTA_DEL_DIA_LOCAL_UNICO = "¿Qué día cree que puede ir?";

/** Minutos que tienen que quedar antes del cierre para ofrecer «hoy»: la instalación demora hora y media. */
const MARGEN_PARA_HOY_MIN = 90;

/**
 * Sprint 2 (Competimotor): «¿Puede acercarse hoy o qué día le agendo la cita?»,
 * y sin «hoy» cuando el local ya no alcanza a atenderlo hoy (cerrado, domingo,
 * o a menos de hora y media del cierre). Las dos dicen «qué día», que es lo que
 * `preguntaElDia` reconoce: lo que conteste se registra como su visita.
 */
export function preguntaHoyOCita(ahora: Date, hours = storeHoursEnMemoria()): string {
  const alcanzaHoy = localAtiendeALaHora(hours, null, new Date(ahora.getTime() + MARGEN_PARA_HOY_MIN * 60_000))
    && localAtiendeALaHora(hours, null, ahora);
  return alcanzaHoy ? "¿Puede acercarse hoy o qué día le agendo la cita? 📅" : "¿Qué día le agendo la cita? 📅";
}

/**
 * «Aquí queda nuestro local» y su mapa, en un mismo bloque: el bloque de la
 * ubicación cuando no hay local que elegir (Manuel, 18-nov-2026). La línea del
 * link sale a su propio mensaje (`estructurarTurno`); la frase queda justo
 * antes, así se lee de quién es el mapa. `cola` sigue a la frase en la misma
 * oración («…, puede pasar sin compromiso…»).
 */
export function ubicacionDelLocalUnico(cola?: string, mapa: string = buildStoreLinksBlock()): string {
  if (!mapa) return cola ? `${cola[0].toUpperCase()}${cola.slice(1)}.` : "";
  return `Aquí queda nuestro local${cola ? `, ${cola}` : ""}:\n${mapa}`;
}

/**
 * La invitación a pasar con los mapas ya armados (la cotización directa y la
 * recotización la pegan bajo el acuse). Con un solo local es «Aquí queda
 * nuestro local, puede pasar…»; con varios, la de siempre, idéntica para Depot.
 */
export function invitacionConMapas(mapas: string): string {
  const invitacion = "puede pasar sin compromiso a verlas y probarlas en su vehículo";
  if (!hayQueElegirLocal) return ubicacionDelLocalUnico(invitacion, mapas);
  return [invitacionDelNegocio(), mapas].filter(Boolean).join("\n");
}

/** La frase antes de los mapas: la de siempre, o la que Neumo le está probando a este cliente (vacía = ninguna). */
const invitacionDelNegocio = (): string =>
  textoDeNeumo("invitacion") ?? "Puede pasar sin compromiso a verlas y probarlas en su vehículo.";

/**
 * El cierre de la cotización, en DOS mensajes en vez de uno.
 *
 * Joaquín, 26-ago-2026, dictando el orden que quiere: «foto; mensaje corto con
 * las dos ubicaciones que igual diga sin compromiso en algún lado; y otro
 * mensaje diciendo a cuál de las dos le queda mejor ir».
 *
 * El motivo es de venta y no de estética: metida dentro del bloque de los dos
 * links, la pregunta se lee como pie de página de dos URLs y el cliente la
 * saltea. Sola, en un mensaje de una línea, es lo último que le queda en
 * pantalla — y es una pregunta de dos opciones, la más fácil de contestar que
 * tiene el bot.
 *
 * El día NO se pregunta acá a propósito: se pregunta cuando ya eligió local,
 * junto con la cifra del descuento (ver `buildVisitPlanQuestion`). Dos datos en
 * un mismo mensaje era lo que hacía que contestaran uno solo.
 */
export function buildStoreChoiceBlocks(): { ubicaciones: string; pregunta: string } {
  // Con un solo local no hay elección: el local y, aparte, el día.
  if (!hayQueElegirLocal) {
    return {
      ubicaciones: ubicacionDelLocalUnico("puede pasar sin compromiso a verlas y probarlas en su vehículo"),
      // Sprint 2 (Competimotor): la pregunta con dos salidas («hoy» solo si alcanza a atenderlo).
      pregunta: politica.ventaConDosPrecios === true ? preguntaHoyOCita(new Date()) : `${PREGUNTA_DEL_DIA_LOCAL_UNICO} 📅`,
    };
  }
  const mapas = buildStoreLinksBlock();
  return {
    ubicaciones: [invitacionDelNegocio(), mapas].filter(Boolean).join("\n"),
    pregunta: `${PREGUNTA_DE_LOCAL} 📍`,
  };
}

/**
 * VARIANTE CORTA del mensaje que acompaña la cotización (checklist v3, R-24).
 *
 * Prueba par / impar (`domain/varianteAB.ts`): los teléfonos pares reciben el
 * cierre de siempre (variante A: «Puede pasar sin compromiso…» con los mapas y,
 * aparte, la pregunta; o la pregunta del día con el motivo del descuento); los
 * impares reciben esto (variante B): UN solo mensaje con la misma pregunta y
 * los mapas, sin la invitación ni el motivo. La pregunta es la MISMA que la de
 * la variante A, palabra por palabra, para que los detectores que leen la
 * respuesta del cliente (`preguntamosElLocal`, `preguntaElDia`) no distingan
 * variantes: lo único que cambia es lo que la rodea.
 *
 * No toca lo obligatorio: el aviso de medida distinta a la pedida, el de stock
 * corto, el de cantidad y la validez viajan en otros bloques del turno (y en la
 * pieza), fuera de este cierre.
 */
export function cierreCortoDeLaCotizacion(input: { localElegido?: string | null; ahora?: Date } = {}): string {
  const debajo = (pregunta: string, mapas: string) => (mapas ? `${pregunta}\n${mapas}` : pregunta);
  if (!hayQueElegirLocal) {
    const pregunta = politica.ventaConDosPrecios === true
      ? preguntaHoyOCita(input.ahora ?? new Date())
      : `${PREGUNTA_DEL_DIA_LOCAL_UNICO} 📅`;
    return debajo(pregunta, buildStoreLinksBlock());
  }
  if (input.localElegido) {
    return debajo(
      `¿Qué día cree que puede pasar por *${input.localElegido}*? 📅`,
      buildStoreLinksBlock(input.localElegido, { soloDestacado: true }),
    );
  }
  return debajo(`${PREGUNTA_DE_LOCAL} 📍`, buildStoreLinksBlock());
}

/**
 * Los mapas de los locales: una línea por local, nombre y link. Nada más.
 *
 * La dirección escrita salió de aquí el 18-ago. El reclamo de Manuel fue exacto
 * —«están muy repetitivas las ubicaciones, solo con poner los links nos
 * ahorramos los parrafotes»—: una calle y una referencia no le dicen a nadie
 * cómo llegar, y repetidas dos veces por local convierten el cierre en un muro
 * de texto. El link de Maps hace las dos cosas que la dirección no hace: abre
 * la ruta y se ve de un vistazo.
 *
 * El 18-ago se decidió mandarlos al CONFIRMAR la ubicación y nunca al
 * preguntarla —«un link dentro de una pregunta es ruido»—. Joaquín revirtió esa
 * regla el 25-ago viendo los chats: «la gente se queda sin ubicación porque el
 * bot espera el pin; que cuando diga los lugares, mande los links de una». Y le
 * pasó al propio Manuel, que recibió «¿qué día puede pasar y cuál local?» sin
 * un solo mapa. El link no es el ruido: PREGUNTAR a cuál local va sin decirle
 * dónde quedan es lo que deja al cliente sin poder contestar.
 *
 * Así que ahora la pregunta por el local los lleva pegados (ver
 * `buildVisitPlanQuestion`). Dos líneas, una por local, siguen sin ser un muro
 * de texto — lo que era muro eran las calles escritas, y esas no volvieron.
 *
 * Si se pasa `destacado`, ese local va primero. Con `soloDestacado` va SOLO ese:
 * cuando el cliente ya eligió local o preguntó por uno, el otro link es ruido.
 */
export function buildStoreLinksBlock(
  destacado?: string | null,
  opciones?: { soloDestacado?: boolean },
): string {
  // Con `referencia` (Competimotor, 17-nov) entran TODOS los locales, también
  // el que todavía no tiene link: si no, «Mundillantas Kenda» desaparecía de la
  // lista y el cliente no sabía que existía. Cada uno dice dónde queda.
  const conReferencia = business.stores.some((store) => store.referencia);
  const conMapa = business.stores.filter((store) => Boolean(store.mapsUrl) || (conReferencia && store.referencia));
  if (!conMapa.length) return "";
  // El nombre llega completo desde la base («Depot Tire Quito Sur»), pero
  // también abreviado desde quien solo tiene «Cumbayá» a mano. Un `soloDestacado`
  // que no calza devolvía los DOS links contradiciendo al texto que lo acompaña.
  const elegido = destacado
    ? conMapa.find((store) => store.name === destacado) ?? conMapa.find((store) => store.name.includes(destacado))
    : undefined;
  const mostrados = !elegido
    ? conMapa
    : opciones?.soloDestacado
      ? [elegido]
      : [elegido, ...conMapa.filter((store) => store !== elegido)];
  if (conReferencia) {
    // UNA LÍNEA POR LOCAL, con el link en la misma línea (17-nov): el turno
    // saca las líneas con link a su propio mensaje (`estructurarTurno`), y con
    // el link en otra línea el cliente recibía los links sueltos sin saber de
    // qué local era cada uno.
    return mostrados
      .map((store) => `📍 *${store.name}* (${store.referencia ?? store.address}): ${store.mapsUrl ?? ""}`.trimEnd())
      .join("\n");
  }
  return mostrados.map((store) => `📍 *${store.name}*: ${store.mapsUrl}`).join("\n");
}

/** Cotización: número, total y vigencia. El desglose ya está en la imagen. */
/**
 * El texto que acompaña a la cotización — y con la foto enviada, NINGUNO.
 *
 * Hasta el 26-ago este turno mandaba la imagen y debajo un resumen en palabras
 * («1 × FALKEN WILDPEAK A/T 4W: $221.77»). Joaquín, viendo el chat de Andrés
 * Tamayo: «quiero reducir la cantidad de texto… ese mensaje que ya no haya y
 * sea más por las fotos». Tiene razón por partida doble: el resumen no agrega
 * nada que la pieza no muestre mejor, y —al repetir cifras y número de
 * cotización— es la superficie donde el bot se contradice consigo mismo. En ese
 * chat esa línea fue justo el borrador que el guardián tuvo que corregir tres
 * veces.
 *
 * Cuando la foto NO salió sigue yendo el detalle completo: ahí el texto es lo
 * único que le queda al cliente y quedarse sin cotización es peor que leer de
 * más (fallo del demo del 20-jul).
 */
export function textoDeLaCotizacion(
  soloLaFoto: boolean,
  selection: CatalogQuoteSelection,
  customerName = "",
  offerDiscount?: { amount: number; finalTotal: number; condition: string; expiresAt?: Date | null },
  firmados?: PreciosFirmados,
): string | null {
  return soloLaFoto
    ? null
    : buildSingleQuoteMessageDetallado(selection, customerName, offerDiscount, firmados);
}

/** Comparativa: una línea por modelo con la diferencia práctica, no la ficha. */
export function buildComparisonCaption(products: readonly CatalogItem[]): string {
  return [
    "Le dejo la comparativa 👆",
    "",
    ...products.map((product) => {
      const profile = getTirePatternProfile(product.brand, product.design);
      return `${brandEmoji(product.brand)} *${product.brand} ${product.design}* — ${
        profile ? profile.category : "ver ficha"
      } · ${money(product.minimumPriceWithTax)} c/u`;
    }),
  ].join("\n");
}

export function buildComparisonMessageDetallado(
  products: readonly CatalogItem[],
  // Revisión del 26-oct: el PDF de comparación ya decía «3x4» y este respaldo
  // seguía con «−25%» en el mismo turno. Mismo rótulo que la cotización suelta.
  modoPromocion?: ModoPromocion,
): string {
  const lines = products.flatMap((product) => [
    `🔹 ${product.brand} ${product.design} — ${product.sizeLabel ?? product.name}`,
    `   💰 ${money(product.minimumPriceWithTax)} (antes ${money(product.customerPriceWithTax)}, ${
      etiquetaDePromocion(modoPromocion ?? modoDelCodigo(product.code), discount(product)).clase === "3x4" ? "4x3 · 4 llantas por el precio de 3" : `−${discount(product)}%`
    })`,
    ...(specLine(product) ? [`   📦 ${specLine(product)}`] : []),
    `   ⭐ ${warrantyForBrand(product.brand).factory}`,
    ...(warrantyForBrand(product.brand).roadHazard
      ? [`   🔒 ${warrantyForBrand(product.brand).roadHazard}`]
      : []),
    "",
  ]);
  return [
    `Comparativa de Llantas — ${dateLabel()}`,
    "",
    ...lines,
    NOTA_DE_PRECIOS,
  ]
    .join("\n")
    .trim();
}

/**
 * Muro completo de opciones. Ya NO es el camino normal: solo se usa cuando la
 * imagen no salió, para que el cliente nunca se quede sin la información.
 */
export function buildCustomerOptionsMessageDetallado(
  products: readonly CatalogItem[],
  _customerName = "",
): string {
  const groups = new Map<string, CatalogItem[]>();
  for (const product of products) {
    const current = groups.get(product.brand) ?? [];
    current.push(product);
    groups.set(product.brand, current);
  }
  // Esta pieza normalmente se envía a mitad de una conversación activa.
  // No reinicia el saludo ni repite el nombre del cliente.
  const lines: string[] = ["Opciones disponibles:", ""];
  for (const [brand, brandProducts] of groups) {
    lines.push(`${brandEmoji(brand)} ${brand.toUpperCase()}`);
    for (const product of brandProducts) {
      const warranty = warrantyForBrand(product.brand);
      lines.push(
        `• ${product.design} — ${money(product.customerPriceWithTax)} → ${money(product.minimumPriceWithTax)}`,
        `  ${availabilityLine(product)}`,
        ...(specLine(product) ? [`  📦 ${specLine(product)}`] : []),
        `  ⭐ ${warranty.factory}`,
        ...(warranty.roadHazard ? [`  🔒 ${warranty.roadHazard}`] : []),
      );
    }
    lines.push("");
  }
  lines.push(NOTA_DE_PRECIOS, "Confirma vigencia y stock al momento de comprar.");
  return lines.join("\n").trim();
}

export function buildDistributorOptionsMessage(
  products: readonly CatalogItem[],
): string {
  const lines = products.flatMap((product) => {
    const stock =
      product.availability === "available"
        ? `Disponible (${Math.floor(product.stock)})`
        : product.availability === "check"
          ? `Consultar (${Math.floor(product.stock)})`
          : "Agotada";
    return [
      `🔹 ${product.brand} ${product.design} — ${product.sizeLabel ?? product.name}`,
      `   Cliente ${money(product.minimumPriceWithTax)} · PVP ${money(product.customerPriceWithTax)}`,
      `   🔒 Distribuidor ${money(product.distributorPriceWithTax)}`,
      `   📦 ${stock}${specLine(product) ? ` · ${specLine(product)}` : ""}`,
      "",
    ];
  });
  return [
    `Opciones para distribuidor — ${dateLabel()}`,
    "",
    ...lines,
    "Valores incluyen IVA. Confirma stock antes de cerrar el pedido.",
  ]
    .join("\n")
    .trim();
}

/** Cotización completa en texto. Respaldo para cuando la imagen y el PDF fallan. */
/**
 * El respaldo en texto cuando la pieza no salió.
 *
 * Sin número de cotización ni número de venta desde el 26-ago (Joaquín):
 * «número de cotización más código de descuento ya demasiadas vainas… lo
 * dejaría solo con el código de descuento del 2 %». El cliente no llega al
 * local recitando un COT-MTACN72K; llega con el cupón, que sí es corto y sí se
 * dicta en caja. Los números siguen vivos donde hacen falta: en la pieza, en el
 * aviso al asesor y en la base.
 */
export function buildSingleQuoteMessageDetallado(
  selection: CatalogQuoteSelection,
  customerName = "",
  offerDiscount?: { amount: number; finalTotal: number; condition: string; expiresAt?: Date | null },
  firmados?: PreciosFirmados,
  // La promoción como la nombra la pieza (Ajustes → Piezas). Sin pasarla, la
  // que dejó leída el render de la pieza en este mismo turno.
  modoPromocionDado?: ModoPromocion,
): string {
  const { product, quantity } = selection;
  const modoPromocion = modoPromocionDado ?? modoDelCodigo(product.code);
  const warranty = warrantyForBrand(product.brand);
  const hoy = firmados?.unitarioConIva ?? product.minimumPriceWithTax;
  const lista = firmados?.listaConIva ?? product.customerPriceWithTax;
  const rebaja = firmados ? porcentaje(lista, hoy) : discount(product);
  // Con la cantidad: 2 llantas «paga 3 lleva 4» no tiene sentido (26-oct).
  // Con el Black Friday de la 2.ª llanta gana la de temporada: no va el 4x3 encima.
  const segunda = firmados?.segundaLlanta ?? null;
  const promocion = etiquetaDePromocion(segunda ? "porcentaje" : modoPromocion, rebaja, quantity);
  const sello = promocion.clase === "3x4" ? "4x3 · 4 llantas por el precio de 3" : `−${rebaja}%`;
  const total = offerDiscount?.finalTotal ?? firmados?.total ?? product.minimumPriceWithTax * quantity;
  return [
    `📄 Cotización — ${dateLabel()}`,
    `${brandEmoji(product.brand)} ${product.brand} ${product.design} — ${product.sizeLabel ?? product.name}`,
    segunda && rebaja <= 0 ? `💰 ${money(hoy)} c/u` : `💰 ${money(hoy)} c/u (antes ${money(lista)}, ${sello})`,
    ...(segunda ? [
      `🖤 ${segunda.nombre}: −${segunda.porcentaje} % en su ${paresEnPalabras(segunda.unidades)} llanta → ${cuentaDeSegundaLlanta(quantity, segunda)} (${money(segunda.ahorroConIva)} menos)`,
    ] : []),
    // Precio especial por código (Black Friday de Competimotor): el precio de
    // arriba ya es el de la promo; acá va su nombre y hasta cuándo rige.
    ...(!segunda && rebaja > 0 && lineaDePromocionDePrecio(product.promocionDePrecio)
      ? [lineaDePromocionDePrecio(product.promocionDePrecio)!]
      : []),
    // Regalos de la pestaña Promociones: no cambian el precio, se dicen.
    ...(product.regalosDePromocion ?? []).map((r) => `🎁 *${r.nombre}*: ${r.texto}${r.vigenciaCorta ? ` (${r.vigenciaCorta})` : ""}`),
    `🛞 ${quantity} llanta${quantity === 1 ? "" : "s"}: ${money(total)}`,
    ...(offerDiscount ? [
      `1️⃣ Descuento base ${business.name}: de ${money(lista)} a ${money(hoy)} c/u (${sello}).`,
      `2️⃣ Descuento EXTRA del asesor: −${money(offerDiscount.amount)}.`,
      `⚠️ Este segundo descuento aplica ÚNICAMENTE si: ${offerDiscount.condition}.`,
      `💰 Total final cumpliendo la condición: ${money(total)}. Si no la cumple, conserva solo el precio base.`,
    ] : []),
    ...(specLine(product) ? [`📦 ${specLine(product)}`] : []),
    availabilityLine(product),
    `⭐ ${warranty.factory}`,
    ...(warranty.roadHazard ? [`🔒 ${warranty.roadHazard}`] : []),
    "",
    offerDiscount?.expiresAt
      ? `${NOTA_DE_PRECIO_UNITARIO} Oferta vigente hasta ${offerDiscount.expiresAt.toLocaleString("es-EC", { timeZone: "America/Guayaquil" })}.`
      : `${NOTA_DE_PRECIO_UNITARIO} Vigencia por confirmar con el asesor.`,
    // Aquí NO va ninguna pregunta por la ubicación: este bloque sale en el mismo
    // turno que buildVisitPlanQuestion, que ya pregunta el día y el local. Tener
    // las dos era lo que hacía que el bot enumerara los locales y acto seguido
    // preguntara dónde vive el cliente.
  ]
    .filter(Boolean)
    .join("\n")
    .trim();
}

/** Compatibilidad temporal con consumidores anteriores. */
export function buildCustomerQuoteMessage(
  selections: readonly CatalogQuoteSelection[],
  customerName = "",
): string {
  return selections.length === 1
    ? buildSingleQuoteMessageDetallado(selections[0], customerName)
    : buildCustomerOptionsMessageDetallado(
        selections.map(({ product }) => product),
        customerName,
      );
}

/**
 * Las notas de precios al pie de los mensajes salen del perfil; sin el campo,
 * la frase de siempre (que era la de Depot). `sinPendiente`: una nota sin
 * confirmar se reemplaza por el respaldo neutro, nunca llega al cliente.
 * Se usan más arriba dentro de funciones, que corren después de cargar el
 * módulo: declararlas acá no las deja sin valor.
 */
const NOTA_DE_PRECIOS = sinPendiente(
  negocio.piezas.notaDePrecios ?? "Precios por unidad incluyen IVA y Ecovalor.",
  "Precios por unidad con impuestos incluidos.",
);
const NOTA_DE_PRECIO_UNITARIO = sinPendiente(
  negocio.piezas.notaDePrecioUnitario ?? "Precio incluye IVA y Ecovalor.",
  "Precio con impuestos incluidos.",
);

/**
 * La garantía que ve el cliente, por marca — leída de `negocio.garantias` en
 * vez de los `includes` que tenían cosidas las marcas de Depot (R-05). La
 * clave se busca por `includes` sin mayúsculas, como siempre («falken ziex»
 * encuentra Falken); lo que no calza cae en `default`. `golpesMeses: 0` = sin
 * seguro contra golpes, y `fabricaAnios: 0` = garantía todavía sin confirmar
 * con el cliente nuevo: se dice «por confirmar», nunca «0 años».
 */
export function garantiaDelPerfil(brand: string): { golpesMeses: number; fabricaAnios: number } {
  const normalized = brand.toLowerCase();
  const clave = Object.keys(negocio.garantias).find(
    (k) => k !== "default" && normalized.includes(k.toLowerCase()),
  );
  return (clave ? negocio.garantias[clave] : undefined)
    ?? negocio.garantias.default
    ?? { golpesMeses: 0, fabricaAnios: 0 };
}

export function warrantyForBrand(brand: string): {
  factory: string;
  roadHazard: string | null;
  roadHazardMonths: number | null;
} {
  const garantia = garantiaDelPerfil(brand);
  const roadHazardMonths = garantia.golpesMeses > 0 ? garantia.golpesMeses : null;
  return {
    factory: garantia.fabricaAnios > 0
      ? `${plazoDeFabricaEnTexto(garantia.fabricaAnios)} garantía de fábrica contra defectos de fabricación`
      : "Garantía de fábrica por confirmar con el asesor",
    roadHazard: roadHazardMonths
      ? `${roadHazardMonths} meses ${textosDelSeguro(negocio).enTexto}`
      : null,
    roadHazardMonths,
  };
}

function specLine(product: CatalogItem): string | null {
  if (!product.loadSpeed) return null;
  const details = [
    product.loadSpeed.loadKg ? `${product.loadSpeed.loadKg}kg` : null,
    product.loadSpeed.speedKmh ? `${product.loadSpeed.speedKmh}km/h` : null,
  ].filter(Boolean);
  return details.length
    ? `${product.loadSpeed.code} (${details.join(" · ")})`
    : product.loadSpeed.code;
}

function availabilityLine(product: CatalogItem): string {
  return product.availability === "available"
    ? "✅ Disponible"
    : product.availability === "check"
      ? "⚠️ Consultar disponibilidad"
      : "⛔ Agotada";
}

function discount(product: CatalogItem): number {
  if (product.customerPriceWithTax <= 0) return 0;
  return Math.round(
    (1 - product.minimumPriceWithTax / product.customerPriceWithTax) * 100,
  );
}

/**
 * Los números QUE FIRMA la cotización, para que el texto del chat no los
 * recalcule por su cuenta (16-ago).
 *
 * `generar_cotizacion` confirma el precio contra el Interbot en el momento
 * (`refreshPriceForSize` + `getInterbotPrice`) y con ESE número construye la
 * cotización y la imagen. Pero el texto que se le manda al cliente se armaba
 * con `product.minimumPriceWithTax`, que es la foto del catálogo en memoria y
 * solo se actualiza en el barrido completo. Resultado: el total que el cliente
 * leía en el chat podía no ser el de la cotización que presenta en la tienda.
 * Y aun coincidiendo el precio, los dos caminos redondeaban distinto y ~13 %
 * de las combinaciones daban un centavo de diferencia.
 *
 * Cuando viene esto, manda esto. Es opcional para no romper a los llamadores
 * que solo tienen el catálogo a mano.
 */
export interface PreciosFirmados {
  /** Unitario con IVA, el mismo que imprime la pieza. */
  unitarioConIva: number;
  /** Precio anterior con IVA (el tachado). */
  listaConIva: number;
  /** Total con IVA de la cotización, ya por la cantidad. */
  total: number;
  /** Black Friday: las pares con el 60 %, la misma de la línea firmada. */
  segundaLlanta?: SegundaLlanta | null;
}

function porcentaje(listaConIva: number, hoyConIva: number): number {
  if (listaConIva <= 0 || hoyConIva >= listaConIva) return 0;
  return Math.round((1 - hoyConIva / listaConIva) * 100);
}

function brandEmoji(brand: string): string {
  const normalized = brand.toLowerCase();
  if (normalized.includes("falken")) return "🔵";
  if (normalized.includes("kenda")) return "🔴";
  if (normalized.includes("winrun")) return "🟢";
  return "⚫";
}

function dateLabel(): string {
  return new Intl.DateTimeFormat("es-EC", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Guayaquil",
  }).format(new Date());
}

/**
 * $600.96, con punto decimal — el MISMO formato que la pieza renderizada
 * (depotPosters) y que los totales que las herramientas devuelven al modelo.
 *
 * Antes esto formateaba con locale es-EC, que escribe «$600,96»: el caption
 * contradecía a la propia imagen y a los datos duros de la cotización, y el
 * Ángel Guardián lo corrigió 4 veces en 2 días como precio_incorrecto ALTA.
 * Un solo formato canónico en todo el stack elimina la categoría de raíz.
 */
function money(value: number): string {
  return `$${value.toFixed(2)}`;
}

/**
 * LO QUE LA LÁMINA DICE, ESCRITO: la respuesta cuando el turno se quedó sin
 * texto después de quitarle una pregunta que no correspondía.
 *
 * Familia 3 (auditoría del 19-oct, chat 29418): el cliente escribió
 * «245/75/16», salió la lámina y el cierre pedía «la medida exacta»; el
 * candado `la_medida_del_cliente_no_se_cuestiona` lo quitó, el turno quedó
 * vacío y le llegó «Le consulto con un asesor». Lo que correspondía era lo que
 * el Guardián había escrito: los precios de la lámina y «¿Le cotizo la 1, la 2
 * o la 3?». Con una sola opción, esa y «¿Se la cotizo?». Null si la pieza no
 * trae precios.
 */
export function textoDeLaPieza(
  metadata: { escalones?: unknown; cantidad?: unknown; sizeLabel?: unknown } | null | undefined,
): string | null {
  const medida = typeof metadata?.sizeLabel === "string" && metadata.sizeLabel ? ` *${metadata.sizeLabel}*` : " su medida";
  const pieza = listaDeLaPieza(metadata);
  if (pieza) {
    return `Para${medida} tengo estas opciones:\n\n${textoDeLaLista(pieza.lista, pieza.cantidad)}`;
  }
  const esc = metadata?.escalones as
    Record<string, { codigo?: string; nombre?: string; precio_con_iva?: number; segunda_llanta?: SegundaLlanta | null } | null> | null | undefined;
  const unica = esc ? Object.values(esc).find((o) => o?.nombre && Number(o.precio_con_iva) > 0) : null;
  if (!unica) return null;
  const cantidad = Number.isInteger(metadata?.cantidad) && Number(metadata?.cantidad) >= 1 ? Number(metadata?.cantidad) : 4;
  const precio = Number(unica.precio_con_iva);
  const total = Math.round(precio * cantidad * 100) / 100;
  // Con Black Friday guardado en la pieza, la cuenta ya trae el total del juego.
  const dicho = precioDeLaOpcionGuardada(politica.promocionDeTemporada, { precio_con_iva: precio, segunda_llanta: unica.segunda_llanta }, { negrita: true });
  const conPromo = segundaGuardadaVigente(politica.promocionDeTemporada, unica.segunda_llanta) !== null;
  const conTotal = conPromo ? dicho : `${dicho} · ${cantidad} = *$${total.toFixed(2)}*`;
  return `Para${medida} tengo la *${unica.nombre!.trim()}* — ${conTotal}.\n\n¿Se la cotizo?`;
}
