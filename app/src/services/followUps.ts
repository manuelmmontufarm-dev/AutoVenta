import { randomUUID } from "node:crypto";
import { rellenar } from "../domain/neumo.js";
import { asignacion } from "../domain/neumoPlan.js";
import { PREGUNTA_DE_LOCAL } from "../domain/storeSelection.js";
import { anotarExposicion, planAlDia } from "./neumoPlan.js";
import { createHash } from "node:crypto";
import { business, config } from "../config.js";
import { sql } from "../db/client.js";
import { porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import {
  computeInWindowSchedule,
  cuandoRevisaElAsesor,
  detectNegativeSentiment,
  detectOptOut,
  type FollowUpPolicy,
} from "../domain/followUps.js";
import { isStage, type Stage } from "../domain/pipeline.js";
import { pidioPrecioOCotizacion } from "../domain/salesIntent.js";
import {
  buildContextualFollowUpMessage,
  followUpNeedsStoreLinks,
  inferProductCode,
  type FollowUpMessageContext,
  type FollowUpMessageKind,
} from "../domain/followUpMessages.js";
import { buildStoreLinksBlock } from "./quoteMessages.js";
import { emitLiveEvent } from "./liveEvents.js";
import { aceptaElAsesor, pideUnAsesor } from "../domain/pideAsesor.js";
import { motivoParaNoSeguir, sinVisitaDelSeguimiento, type MotivoSinSeguimiento } from "../domain/sinSeguimiento.js";
import { medidaCanonica, parseTireSize } from "../domain/tireSize.js";
import { generateFollowUpCopy } from "./followUpCopy.js";
import { catalogStatus, findByCode, searchByLabel, searchBySize } from "./catalog.js";
import { lineaDeLista, listaDeLaPieza } from "../domain/listaDeOpciones.js";
import { laElegidaEnElHilo, objecionALaLlanta, type OrigenDeLaLlanta } from "../domain/llantaDelSeguimiento.js";
import type { Escalones, OpcionListada } from "../domain/eleccionDelCliente.js";
import { medidaConfirmadaPorCliente } from "../domain/medidaConfirmada.js";
import { medidasPermitidas } from "../domain/medidaPedida.js";
import { precioEnEfectivoDeUnaLlanta } from "../domain/preciosPorPago.js";
import { cantidadValidaDeLaFicha } from "../domain/cantidadGrande.js";
import { listaVigenteDeLaPieza } from "./listaVigente.js";
import { opcionEnDigitos } from "../domain/opcionEnLetras.js";
import { asesoresActivos, notifyAdvisor } from "./advisorNotifications.js";
import { minimoParaMostrar } from "../domain/stockCorto.js";
import { politica } from "../negocio/politica.js";
import { negocio } from "../negocio/index.js";
import { getStoreHours, storeHoursEnMemoria, visitaEnDiaCerrado } from "./settings.js";
import { conElLocalUnico, type SalidaDelSeguimiento } from "../domain/followUpMessages.js";
import { loQueDijoElCliente } from "../domain/fechaDeVisita.js";
import { nextBusinessInstant } from "../domain/followUps.js";

export type FollowUpJobStatus =
  | "scheduled"
  | "processing"
  | "sent"
  | "blocked"
  | "cancelled"
  | "failed";

export interface FollowUpJob {
  id: number;
  conversation_id: number;
  cycle: number;
  type: string;
  channel: string;
  due_at: Date;
  window_closes_at: Date | null;
  status: FollowUpJobStatus;
  idempotency_key: string;
  payload: Record<string, unknown>;
  attempt_count: number;
  cancel_reason: string | null;
  created_at: Date;
  executed_at: Date | null;
}

interface PolicyRow {
  enabled: boolean;
  timezone: string;
  business_hours: Record<string, { open: string; close: string } | null>;
  enabled_stages: string[];
  first_delay_minutes: number;
  second_before_close_minutes: number;
  minimum_gap_minutes: number;
  max_in_window_attempts: number;
  max_post_window_attempts: number;
  post_window_gap_minutes: number;
  advisor_alert_days: number;
  recommend_close_days: number;
  require_consent: boolean;
  respect_opt_out: boolean;
  never_outside_hours: boolean;
  max_messages_per_day: number;
  pause_on_human_control: boolean;
  stage_prompts: Partial<Record<Stage, string>>;
}

interface ConversationForFollowUp {
  id: number;
  phone: string;
  name: string | null;
  stage: Stage;
  status: "open" | "closed";
  assigned_to: "bot" | "human";
  current_cycle: number;
  tire_size: string | null;
  selected_product_code: string | null;
  selected_quantity: number | null;
  nearest_store: string | null;
  customer_commitment: string | null;
  visit_date: Date | null;
  visit_time_label: string | null;
  follow_up_reason: string | null;
  customer_opt_in: boolean;
  opted_out_at: Date | null;
  negative_sentiment_at: Date | null;
  last_customer_message_at: Date | null;
  last_assistant_message_at: Date | null;
  bot_paused_until: Date | null;
  quote_number: string | null;
  quote_total: string | number | null;
  summary: string | null;
  active_discount_amount: string | number | null;
  active_discount_condition: string | null;
  active_discount_final_total: string | number | null;
}

const FOLLOW_UP_PLAN_VERSION = "v5";

function policyScheduleSignature(policy: FollowUpPolicy): string {
  return createHash("sha256").update(JSON.stringify({
    timezone: policy.timezone,
    businessHours: policy.businessHours,
    enabledStages: policy.enabledStages,
    firstDelayMinutes: policy.firstDelayMinutes,
    secondBeforeCloseMinutes: policy.secondBeforeCloseMinutes,
    minimumGapMinutes: policy.minimumGapMinutes,
    maxInWindowAttempts: policy.maxInWindowAttempts,
    neverOutsideHours: policy.neverOutsideHours,
  })).digest("hex").slice(0, 10);
}

export async function getFollowUpPolicy(): Promise<FollowUpPolicy> {
  const [row] = await sql<PolicyRow[]>`
    select * from follow_up_policies where policy_key = 'default'
  `;
  if (!row) throw new Error("No existe la política default de seguimientos");
  const enabledStages = row.enabled_stages.filter(isStage);
  return {
    enabled: row.enabled,
    timezone: row.timezone,
    businessHours: Object.fromEntries(
      Object.entries(row.business_hours).map(([day, hours]) => [Number(day), hours]),
    ),
    enabledStages,
    firstDelayMinutes: row.first_delay_minutes,
    secondBeforeCloseMinutes: row.second_before_close_minutes,
    minimumGapMinutes: row.minimum_gap_minutes,
    maxInWindowAttempts: row.max_in_window_attempts,
    maxPostWindowAttempts: row.max_post_window_attempts,
    postWindowGapMinutes: row.post_window_gap_minutes,
    advisorAlertDays: row.advisor_alert_days,
    recommendCloseDays: row.recommend_close_days,
    requireConsent: row.require_consent,
    respectOptOut: row.respect_opt_out,
    neverOutsideHours: row.never_outside_hours,
    maxMessagesPerDay: row.max_messages_per_day,
    pauseOnHumanControl: row.pause_on_human_control,
    stagePrompts: row.stage_prompts ?? {},
  };
}

async function getConversationForFollowUp(
  conversationId: number,
): Promise<ConversationForFollowUp | null> {
  const [row] = await sql<ConversationForFollowUp[]>`
    select c.id, c.phone, c.name, c.stage, c.status, c.assigned_to,
      c.current_cycle, c.tire_size, coalesce(c.selected_product_code, s.selected_option) as selected_product_code,
      c.selected_quantity, c.nearest_store, c.visit_date, c.visit_time_label,
      case when c.customer_commitment_cycle=c.current_cycle then c.customer_commitment end as customer_commitment,
      case when c.follow_up_reason_cycle=c.current_cycle then c.follow_up_reason end as follow_up_reason,
      c.customer_opt_in, c.opted_out_at,
      c.negative_sentiment_at, c.last_customer_message_at,
      c.last_assistant_message_at, c.bot_paused_until,
      q.quote_number, q.total as quote_total, s.summary,
      d.discount_amount_cents::numeric / 100 as active_discount_amount,
      d.condition_text as active_discount_condition,
      d.final_total_cents::numeric / 100 as active_discount_final_total
    from conversations c
    left join lateral (
      select quote_number, total from quotes
      where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    left join conversation_summaries s
      on s.conversation_id = c.id and s.cycle = c.current_cycle
    left join lateral (
      select discount_amount_cents, condition_text, final_total_cents
      from discount_offers where conversation_id = c.id and cycle = c.current_cycle
        and status in ('approved','offered','accepted')
        and (expires_at is null or expires_at > now())
      order by created_at desc limit 1
    ) d on true
    where c.id = ${conversationId}
  `;
  return row ?? null;
}

/**
 * Los mapas que le tocan a esta conversación: el suyo si ya eligió local, los
 * dos si todavía no. Se calcula aquí —no en el dominio— porque los locales y
 * sus links viven en la config del negocio.
 */
function mapasDelSeguimiento(nearestStore: string | null | undefined): string {
  return buildStoreLinksBlock(nearestStore ?? null, { soloDestacado: Boolean(nearestStore) });
}

/**
 * Los mapas van pegados al texto FINAL, venga de donde venga.
 *
 * El copy determinístico ya los añade solo (`buildContextualFollowUpMessage`),
 * pero el de IA no: reemplaza el texto entero. Y la promesa de Joaquín —«que el
 * seguimiento mande las ubicaciones»— no puede depender de lo que un modelo
 * decida copiar. Así que se comprueba aquí también, sobre el texto que de
 * verdad se va a enviar, y solo se añade si todavía no hay ningún link.
 */
export function conMapasPegados(
  text: string,
  context: FollowUpMessageContext,
  kind: FollowUpMessageKind,
): string {
  if (!followUpNeedsStoreLinks(conElLocalUnico(context), kind)) return text;
  // El modelo no recibe los links (ver `ensureFollowUpJobCopy`), pero puede
  // copiarlos del historial — y un maps.app.goo.gl reproducido a mano por un
  // LLM sale mutilado con facilidad. Cualquier URL que haya escrito se quita
  // y el bloque canónico se pega SIEMPRE: los links solo salen de
  // `buildStoreLinksBlock`, nunca de la pluma del modelo.
  //
  // UNA SOLA VEZ (Sprint 3, Mundillantas 33, 8-dic): el texto determinístico ya
  // traía el bloque; al quitarle las URLs quedaban sus líneas «📍 Local (dir):»
  // sin link y abajo el bloque entero otra vez, los dos locales duplicados. El
  // bloque canónico que ya esté se saca ENTERO antes de pegarlo.
  const bloque = context.storeLinks!.trim();
  // Las líneas «📍 …» son del bloque de locales (su único dueño es
  // `buildStoreLinksBlock`): las que haya escrito otro (el modelo copiándolas
  // del historial) se van con él.
  const sinBloque = text.split(bloque).join("\n").split("\n").filter((l) => !l.trim().startsWith("📍")).join("\n");
  const sinUrls = sinBloque.replace(/https?:\/\/\S+/g, "").replace(/[ \t]+(?=\n|$)/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return `${sinUrls}\n${bloque}`;
}


/**
 * La etiqueta legible de un SKU («KENDA KR20»), para el texto del seguimiento.
 * El código crudo llegó a salirle al cliente («la opción 35405026»); al texto
 * solo va esto, y si el catálogo ya no lo conoce, nada — la medida lo cubre.
 */
function etiquetaDelProducto(codigo: string | null | undefined): string | null {
  if (!codigo) return null;
  const producto = findByCode(codigo);
  if (!producto) return null;
  const etiqueta = [producto.brand, producto.design].filter(Boolean).join(" ").trim();
  return etiqueta || null;
}

/** Lo que la plantilla de seguimiento necesita saber del hilo para no repreguntar. */
export interface ContextoDeOpciones {
  optionsCount: number | null;
  optionsList?: FollowUpMessageContext["optionsList"];
  /** Los nombres de la lista, en el orden que el cliente leyó (para el seguimiento sin precios). */
  optionsNames?: string[];
  /** Esta misma lista ya salió en un seguimiento anterior del ciclo (2b): no se reenvía. */
  listaYaEnviada?: boolean;
  /** Algún precio de la lista vigente difiere del que vio con la lámina (la cabecera no puede decir «que le mostré»). */
  preciosDeHoy?: boolean;
  preferenceAnswered: boolean;
  customerHasNoTireSize: boolean;
  /** Pidió precio o cotización en el ciclo (ver `domain/cotizarLaUnica.ts`). */
  customerAskedPrice?: boolean;
  /** No pasa por el local (`porQueNoPasaPorElLocal`): sin mapas ni visita. */
  sinVisita?: FollowUpMessageContext["sinVisita"];
  /** Hay juego en la medida exacta (ver `juegoEnLaMedida`). */
  juegoEnSuMedida?: boolean | null;
  /** La última lámina era de medidas equivalentes. */
  optionsEquivalentes?: boolean;
  /** Sprint 4: los dos seguimientos distintos de `politica.seguimientos` (Competimotor). */
  seguimientoConPregunta?: FollowUpMessageContext["seguimientoConPregunta"];
  /** Sprint 4: la llanta que recuerda el 1.º seguimiento y su precio en efectivo. */
  recomendada?: FollowUpMessageContext["recomendada"];
}

/**
 * ¿El catálogo tiene, en la medida exacta, una llanta con stock para el juego?
 * Es el hecho que el bot ya usó en el turno («solo hay 1 llanta»): sin él, el
 * seguimiento ofrecía «las opciones que tengo en su medida» a quien acababa de
 * oír que no alcanzaba (28783). `null` cuando no se puede saber (sin medida o
 * sin catálogo cargado): ahí se ofrece como antes.
 */
export function juegoEnLaMedida(tireSize: string | null | undefined, cantidad: number | null | undefined): boolean | null {
  const medida = tireSize ? parseTireSize(tireSize) : null;
  // En pulgadas o convencional («33X12.5R18») se busca por la etiqueta: sin
  // esto, Competimotor 353 recibió dos veces «¿le mando las opciones que tengo
  // en su medida?» sin que se le hubiera encontrado ninguna.
  const etiqueta = medida ? null : medidaCanonica(tireSize ?? "");
  if ((!medida && !etiqueta) || catalogStatus().items === 0) return null;
  const necesarias = cantidad && cantidad > 0 ? cantidad : 4;
  // Con stock único (Competimotor) una alcanza: ver `minimoParaMostrar`.
  return (medida ? searchBySize(medida) : searchByLabel(etiqueta!)).some((item) => item.stock >= minimoParaMostrar(necesarias));
}

/** Los locales, para preguntar a cuál va quien todavía no eligió. */
const nombresDeLocales = () => business.stores.map((store) => store.name);

const RESPUESTA_AL_MENU =
  /^(?:la\s+|el\s+|opci[oó]n\s+)?(?:[123]|1ra|2da|3ra|primera|segunda|tercera|costo|equilibrio|premium|la\s+m[aá]s\s+(?:barata|econ[oó]mica|cara|conveniente)|econ[oó]mica|barata|intermedia)\W*$/i;

/** ¿Esta respuesta del cliente, posterior a la pieza de opciones, contestó el menú? */
export function respondioElMenu(texto: string | null | undefined): boolean {
  // Lo que se revisa es posterior a la pieza de opciones: el menú estaba arriba.
  return RESPUESTA_AL_MENU.test(opcionEnDigitos(texto ?? "", { menuAbierto: true }).trim());
}

/**
 * Cuántas llantas trajo la última pieza de opciones del ciclo y si el cliente
 * ya contestó el menú después de verla. La plantilla del seguimiento decía
 * «compararla con la otra alternativa» con una sola opción en pantalla y
 * volvía a preguntar la prioridad a quien ya había dicho «Premium»
 * (auditoría 2-6 sep, familia A3): no tenía cómo saberlo.
 */
async function contextoDeOpciones(
  conversationId: number,
  cycle: number,
  ficha: { tireSize?: string | null; cantidad?: number | null } = {},
  ahora: Date = new Date(),
): Promise<ContextoDeOpciones> {
  const [pieza] = await sql<{ id: number; created_at: Date; codes: unknown; metadata: { escalones?: unknown; cantidad?: unknown; equivalentes?: unknown } | null }[]>`
    select id, created_at, metadata->'codes' as codes, metadata from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'outbound' and metadata->>'piece' = 'options'
    order by created_at desc, id desc limit 1
  `;
  const optionsCount = Array.isArray(pieza?.codes) ? pieza.codes.length : null;
  const respuestas = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'inbound'
      ${pieza ? sql`and created_at > ${pieza.created_at}` : sql``}
  `;
  const preferenceAnswered = respuestas.some((r) => respondioElMenu(r.content));
  const customerHasNoTireSize = respuestas.some((r) =>
    /\b(?:no\s+(?:la\s+)?(?:tengo|se|s[eé])|sin)\b[^.\n]{0,45}\b(?:medida|numeraci[oó]n|n[uú]mero)\b|\b(?:medida|numeraci[oó]n)\b[^.\n]{0,35}\bno\s+(?:la\s+)?(?:tengo|se|s[eé])\b/i
      .test(r.content ?? "")
  );
  // Todo el ciclo, no solo lo posterior a la pieza: «Precio por favor» suele
  // llegar ANTES de que el bot mande las opciones.
  const todos = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id = ${conversationId} and cycle = ${cycle} and direction = 'inbound'
  `;
  const customerAskedPrice = todos.some((r) => pidioPrecioOCotizacion(r.content ?? ""));
  // El mismo dueño que el cierre de la cotización y los candados de salida:
  // quien compra a distancia o está fuera de Quito no recibe mapas.
  const sinVisita = sinVisitaDelSeguimiento(
    await porQueNoPasaPorElLocal(conversationId, cycle, null),
    await hayCotizacionEnElCiclo(conversationId, cycle),
  );
  // La lista VIGENTE (precio y promo de hoy), no los números que quedaron
  // guardados con la lámina (familia 2a). Y si esa misma lista ya salió en un
  // seguimiento anterior del ciclo, el siguiente solo nombra las opciones (2b).
  const vigente = listaVigenteDeLaPieza(pieza?.metadata, ahora);
  // ¿Alguna línea de hoy dice otra cosa que la que el cliente vio con la lámina?
  const guardada = listaDeLaPieza(pieza?.metadata);
  const preciosDeHoy = Boolean(vigente?.lista && guardada && vigente.lista.some((l) => {
    const antes = guardada.lista.find((g) => g.n === l.n);
    return !antes || lineaDeLista(antes, guardada.cantidad) !== lineaDeLista(l, vigente.cantidad);
  }));
  const listaYaEnviada = vigente?.lista ? await listaYaSalioEnUnSeguimiento(conversationId, cycle, vigente.lista) : false;
  return {
    optionsCount,
    optionsList: vigente?.lista && !listaYaEnviada ? { lista: vigente.lista, cantidad: vigente.cantidad } : null,
    ...(vigente ? { optionsNames: vigente.nombres } : {}),
    ...(listaYaEnviada ? { listaYaEnviada } : {}),
    ...(preciosDeHoy ? { preciosDeHoy } : {}),
    preferenceAnswered, customerHasNoTireSize,
    customerAskedPrice, sinVisita, juegoEnSuMedida: pieza ? null : juegoEnLaMedida(ficha.tireSize, ficha.cantidad),
    optionsEquivalentes: Array.isArray(pieza?.metadata?.equivalentes) && pieza.metadata.equivalentes.length > 0,
    ...(politica.seguimientos
      ? {
        seguimientoConPregunta: {
          incluido: politica.seguimientos.incluidoEnLaCompra,
          direccion: direccionDelLocal(),
        },
        recomendada: await llantaDelSeguimiento(conversationId, cycle, pieza ?? null, ficha.cantidad ?? null),
      }
      : {}),
  };
}

/** «Vía Quevedo km 1½ y Juan León Mera»: dónde queda, con un solo local. Con varios, vacío. */
function direccionDelLocal(): string {
  if (negocio.locales.length !== 1) return "";
  const local = negocio.locales[0];
  return local.referencia?.trim() || local.direccion.trim();
}

/**
 * EL PRECIO EN EFECTIVO O TRANSFERENCIA DE UNA LLANTA, de hoy: el MISMO que
 * imprime la lámina (`precioEnEfectivoDeUnaLlanta`, Sprint 2), con la promoción
 * incluida (Black Friday del cuadro rojo). Null sin Precio B/C o en Depot.
 */
function precioEnEfectivoDeHoy(codigo: string | null | undefined): number | null {
  const item = codigo ? findByCode(codigo) : undefined;
  return item ? precioEnEfectivoDeUnaLlanta(item) : null;
}

/**
 * LA LLANTA QUE NOMBRAN LOS SEGUIMIENTOS DE COMPETIMOTOR Y MUNDILLANTAS, Y LO
 * QUE EL CLIENTE DIJO DE ELLA. Todo de HECHOS, nunca del texto del bot:
 *
 *  1. La COTIZADA (`quotes.items`), si la cotización es lo último que vio.
 *  2. La ELEGIDA por el cliente después de la lámina, con los dueños del
 *     Sprint 2 (`laElegidaEnElHilo` → `loQueEligio` y la oferta aceptada):
 *     botón o número («la 2»), marca o modelo, su precio («2 necesito de
 *     110.40», 3225), o el sí a la oferta de una llanta (Mundillantas 281)
 *     — o la de la ficha (`selected_product_code`).
 *  3. La RECOMENDADA de la lámina (`metadata.recomendado`).
 *
 * Sprint 3 (9-dic): hasta hoy la elegida solo salía de la ficha, que se llena al
 * cotizar; quien eligió y no llegó a la cotización (3810: «la 2» = Winrun, la
 * cotización frenada por la medida) recibía la recomendada (Kenda, $25 más).
 * Además: la medida de ESA llanta y si el cliente la confirmó (3640), y si lo
 * último que dijo fue «está caro» o un rechazo, con la más barata de su medida.
 */
async function llantaDelSeguimiento(
  conversationId: number,
  cycle: number,
  pieza: { created_at: Date; metadata: Record<string, unknown> | null } | null,
  cantidadDeLaFicha: number | null,
): Promise<FollowUpMessageContext["recomendada"]> {
  const [cotizacion] = await sql<{ items: Array<{ code?: string; brand?: string; design?: string; quantity?: number; segundaLlanta?: unknown }> | null; created_at: Date }[]>`
    select items, created_at from quotes where conversation_id = ${conversationId} and cycle = ${cycle}
    order by created_at desc limit 1
  `;
  const entrantes = await sql<{ content: string | null; created_at: Date; metadata: { boton?: { id?: string } } | null }[]>`
    select content, created_at, metadata from messages
    where conversation_id = ${conversationId} and cycle = ${cycle} and direction = 'inbound'
    order by created_at desc, id desc
  `;
  const textosDelCliente = entrantes.map((m) => m.content);
  const despuesDe = (desde: Date | null) => entrantes.filter((m) => !desde || new Date(m.created_at) > new Date(desde));

  const linea = cotizacion?.items?.[0];
  if (linea?.code && (!pieza || new Date(cotizacion.created_at) >= new Date(pieza.created_at))) {
    const nombre = [linea.brand, linea.design].filter(Boolean).join(" ").trim() || etiquetaDelProducto(linea.code);
    if (nombre) {
      const cantidad = Math.max(1, Math.round(Number(linea.quantity) || cantidadDeLaFicha || 4));
      const medida = findByCode(linea.code)?.sizeLabel ?? null;
      const objecion = objecionALaLlanta(despuesDe(cotizacion.created_at).map((m) => m.content));
      return {
        nombre,
        efectivo: linea.segundaLlanta ? null : precioEnEfectivoDeHoy(linea.code),
        cantidad,
        origen: "cotizada",
        medida,
        medidaConfirmada: true,
        objecion,
        masBarata: objecion ? masBarataDeSuMedida(medida, linea.code, cantidad) : null,
      };
    }
  }

  const [ficha] = await sql<{ selected_product_code: string | null }[]>`
    select selected_product_code from conversations where id = ${conversationId}
  `;
  const respuestas = despuesDe(pieza?.created_at ?? null);
  const elegida = await laElegidaDespuesDeLaLamina(conversationId, cycle, pieza);
  const recomendado = typeof pieza?.metadata?.recomendado === "string" ? pieza.metadata.recomendado : null;
  const [codigo, origen]: [string | null, OrigenDeLaLlanta] = elegida
    ? [elegida, "elegida"]
    : ficha?.selected_product_code ? [ficha.selected_product_code, "elegida"] : [recomendado, "recomendada"];
  const nombre = etiquetaDelProducto(codigo);
  if (!codigo || !nombre) return null;
  const cantidad = Number(pieza?.metadata?.cantidad) || cantidadDeLaFicha || politica.juegoCompleto;
  const medida = findByCode(codigo)?.sizeLabel ?? null;
  const objecion = objecionALaLlanta(respuestas.map((m) => m.content));
  const medidaConfirmada = medidaConfirmadaPorCliente(medida, textosDelCliente);
  return {
    nombre,
    efectivo: precioEnEfectivoDeHoy(codigo),
    cantidad,
    origen,
    medida,
    medidaConfirmada,
    medidaDelCliente: medidaConfirmada ? null : medidasPermitidas(textosDelCliente.filter((t): t is string => Boolean(t)))[0] ?? null,
    objecion,
    masBarata: objecion ? masBarataDeSuMedida(medida, codigo, cantidad) : null,
  };
}

/**
 * El HECHO de la llanta para el Guardián de seguimientos (Sprint 3): cuál nombra
 * el recordatorio y por qué. Mismo dueño que el texto (`llantaDelSeguimiento`).
 */
export async function hechoDeLaLlantaDelSeguimiento(conversationId: number, cycle: number): Promise<string | null> {
  const [pieza] = await sql<{ created_at: Date; metadata: Record<string, unknown> | null }[]>`
    select created_at, metadata from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'outbound' and metadata->>'piece' = 'options'
    order by created_at desc, id desc limit 1
  `;
  const llanta = await llantaDelSeguimiento(conversationId, cycle, pieza ?? null, null);
  if (!llanta) return null;
  const nombre = `${llanta.nombre}${llanta.medida ? ` ${llanta.medida}` : ""}`;
  const porque = llanta.origen === "cotizada"
    ? `es la de su COTIZACIÓN vigente`
    : llanta.origen === "elegida"
      ? `la ELIGIÓ el cliente después de ver la lámina (botón, número, marca o precio)`
      : `es la recomendada de la lámina; el cliente no eligió otra`;
  const objecion = llanta.objecion === "precio"
    ? ` Lo último que dijo el cliente es que está CARO: el seguimiento no le repite esa llanta ni su precio${llanta.masBarata ? `; le ofrece la más económica de su medida, ${llanta.masBarata.nombre}` : ""}.`
    : llanta.objecion === "rechazo"
      ? ` Lo último que dijo el cliente RECHAZA lo que vio: el seguimiento no se la recuerda${llanta.masBarata ? `; le ofrece la más económica de su medida, ${llanta.masBarata.nombre}` : ""}.`
      : "";
  const medida = llanta.medidaConfirmada === false && llanta.origen !== "cotizada"
    ? llanta.medidaDelCliente && llanta.medidaDelCliente !== llanta.medida
      ? ` El cliente escribió ${llanta.medidaDelCliente} y esa llanta es ${llanta.medida}: NO son la misma medida. Preguntarle cuál dice el costado, nombrando las dos, es la pregunta legítima del seguimiento (no es re-pregunta); nombrarle una llanta con precio es cotizacion_sin_medida ALTA.`
      : " La medida de esa llanta NO la confirmó el cliente: el seguimiento pide la medida y no nombra llanta; agregarle una llanta o un precio es cotizacion_sin_medida ALTA."
    : "";
  return `LLANTA DEL SEGUIMIENTO (hecho): ${nombre} — ${porque}. Cambiarla por otra de la lámina es **contradiccion** ALTA.${objecion}${medida}`;
}

/**
 * El código de la llanta que el cliente señaló DESPUÉS de la lámina (el más
 * nuevo manda), o null. Botón, número de la lista, marca/modelo o su precio.
 */
async function laElegidaDespuesDeLaLamina(
  conversationId: number,
  cycle: number,
  pieza: { created_at: Date; metadata: Record<string, unknown> | null } | null,
): Promise<string | null> {
  const filas = await sql<{
    role: string; content: string | null; metadata: Record<string, unknown> | null;
    author_kind: string | null; type: string | null; created_at: Date;
  }[]>`
    select role, content, metadata, author_kind, type, created_at from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
    order by created_at asc, id asc
  `;
  const desde = pieza ? filas.findIndex((f) => new Date(f.created_at) > new Date(pieza.created_at)) : 0;
  if (desde < 0) return null;
  const codigos = Array.isArray(pieza?.metadata?.codes) ? (pieza!.metadata!.codes as unknown[]).map(String) : [];
  const vitrina = codigos.map((c) => findByCode(c)).filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ codigo: p.code, marca: p.brand ?? "", diseno: p.design ?? "", medida: p.sizeLabel ?? null }));
  return laElegidaEnElHilo({
    hilo: filas,
    desde,
    vitrina,
    escalones: (pieza?.metadata?.escalones ?? null) as Escalones | null,
    lista: Array.isArray(pieza?.metadata?.lista) ? (pieza!.metadata!.lista as OpcionListada[]) : null,
  });
}

/**
 * La más barata de SU medida con stock para mostrarse, si es OTRA llanta y
 * cuesta menos que la nombrada: lo que se le ofrece a quien dijo «está caro» o
 * rechazó la que vio (3038, 2022). Null si no hay una así.
 */
function masBarataDeSuMedida(
  medida: string | null,
  codigoNombrado: string | null,
  cantidad: number,
): NonNullable<FollowUpMessageContext["recomendada"]>["masBarata"] {
  const size = medida ? parseTireSize(medida) : null;
  if (!size || catalogStatus().items === 0) return null;
  const nombrada = codigoNombrado ? findByCode(codigoNombrado) : undefined;
  const tope = nombrada?.minimumPriceWithTax ?? Infinity;
  const candidata = searchBySize(size)
    .filter((i) => i.sizeLabel === medida && i.code !== codigoNombrado && i.stock >= minimoParaMostrar(cantidad)
      && i.minimumPriceWithTax > 0 && i.minimumPriceWithTax < tope)
    .sort((a, b) => a.minimumPriceWithTax - b.minimumPriceWithTax)[0];
  if (!candidata) return null;
  return {
    nombre: `${candidata.brand ?? ""} ${candidata.design ?? ""}`.trim(),
    medida: candidata.sizeLabel ?? medida,
    efectivo: precioEnEfectivoDeUnaLlanta(candidata),
    cantidad,
  };
}

/**
 * ¿La lista CON PRECIOS de estas opciones ya salió en un seguimiento anterior de
 * este ciclo? Se lee del HECHO que `followUpProcessor` escribe en la metadata
 * del mensaje al enviar (`listaConPrecios: { codigos, cantidad }`), nunca del
 * texto del bot: si el Guardián reescribió una línea o el catálogo movió un
 * precio entre el 1.º y el 2.º, el hecho sigue siendo cierto (regla 9). El 2.º
 * recordatorio solo cambiaba la cabecera y el filtro de calco exacto no lo veía
 * (24 chats). La lista del turno normal no cuenta: el primer seguimiento puede
 * traerla una vez.
 */
async function listaYaSalioEnUnSeguimiento(
  conversationId: number,
  cycle: number,
  lista: readonly import("../domain/listaDeOpciones.js").LineaDeLista[],
): Promise<boolean> {
  const previos = await sql<{ lista: { codigos?: unknown } | null }[]>`
    select metadata->'listaConPrecios' as lista from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'outbound' and metadata ? 'listaConPrecios'
  `;
  const codigos = lista.map((l) => String(l.codigo ?? "")).sort().join("|");
  return previos.some((p) =>
    Array.isArray(p.lista?.codigos) && p.lista.codigos.map(String).sort().join("|") === codigos);
}

/**
 * ¿POR QUÉ ESTE CLIENTE NO RECIBE SEGUIMIENTO? El único lugar que lo decide
 * (auditoría 19-oct, familia 6). Junta lo que el cliente dijo al final del
 * ciclo y dónde está, y se lo pregunta a `domain/sinSeguimiento.ts`. Lo
 * consultan las dos puertas: `scheduleConversationFollowUps` (no agenda) y
 * `processFollowUpJob` (cancela antes de pagar redacción y Guardián).
 */
export async function porQueNoQuiereSeguimiento(
  conversationId: number,
  cycle: number,
): Promise<MotivoSinSeguimiento | null> {
  const ultimos = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id = ${conversationId} and cycle = ${cycle} and direction = 'inbound'
    order by created_at desc, id desc limit 2
  `;
  const [ultimo, anterior] = ultimos;
  if (!ultimo?.content) return null;
  // La última racha del cliente: sus mensajes seguidos, sin que el bot hable
  // en medio. Las respuestas del bot que vinieron DESPUÉS no la cortan.
  const recientes = await sql<{ direction: string; content: string | null; created_at: Date }[]>`
    select direction, content, created_at from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
    order by created_at desc, id desc limit 30
  `;
  const racha: Array<{ content: string; created_at: Date }> = [];
  let enRacha = false;
  for (const m of recientes) {
    if (m.direction === "inbound") {
      enRacha = true;
      if (m.content) racha.push({ content: m.content, created_at: m.created_at });
    } else if (enRacha) break;
  }
  // Un rechazo de antes de una lámina NUEVA no vale: el bot ya ofreció otra cosa
  // («Ninguna gracias, quiero ver otras marcas» → lámina nueva). Es un HECHO de
  // la base (pieza `options` posterior), no una lectura del texto del bot.
  const [ultimaPieza] = await sql<{ created_at: Date }[]>`
    select created_at from messages
    where conversation_id = ${conversationId} and cycle = ${cycle}
      and direction = 'outbound' and metadata->>'piece' = 'options'
    order by created_at desc, id desc limit 1
  `;
  const vigentes = ultimaPieza ? racha.filter((m) => m.created_at > ultimaPieza.created_at) : racha;
  return motivoParaNoSeguir({
    ultimo: ultimo.content,
    anterior: anterior?.content ?? null,
    rachaDelCliente: vigentes.map((m) => m.content),
    sinVisita: await porQueNoPasaPorElLocal(conversationId, cycle, null),
    hayCotizacion: await hayCotizacionEnElCiclo(conversationId, cycle),
    // Sprint 4: solo con la política del negocio (Competimotor). Depot, igual.
    respetarPlazo: Boolean(politica.seguimientos?.respetarPlazoDelCliente),
  });
}

/**
 * EL CLIENTE PIDIÓ TIEMPO: SE ANOTA Y SE ESPERA (Sprint 4, familia F-05 A).
 *
 * 1273 dijo «Ahí yo le escribo… cuando reúna los billetes» y al otro día le
 * llegaron dos «quedo pendiente de su mensaje cuando pueda retomarlo»; 1011
 * avisó «la próxima semana… me quedé sin fondos» y esa tarde le preguntaron
 * «¿Qué día de la próxima semana…?». Lo que dijo queda como HECHO de la
 * conversación (`follow_up_reason` del ciclo, que ven el panel y el reporte),
 * los seguimientos automáticos de ese ciclo ya los canceló quien llama, y
 * queda UNA revisión del asesor —la ventana de WhatsApp ya estará cerrada—
 * días después o en la fecha que dio el cliente, con lo útil a mano: la
 * cotización vigente y que pregunte con algo concreto, nunca «quedo pendiente».
 */
async function registrarPlazoDelCliente(
  conversation: ConversationForFollowUp,
  policy: FollowUpPolicy,
  now: Date,
): Promise<void> {
  const reglas = politica.seguimientos;
  if (!reglas?.respetarPlazoDelCliente) return;
  const [ultimo] = await sql<{ content: string | null; created_at: Date }[]>`
    select content, created_at from messages
    where conversation_id = ${conversation.id} and cycle = ${conversation.current_cycle} and direction = 'inbound'
    order by created_at desc, id desc limit 1
  `;
  const frase = loQueDijoElCliente(ultimo?.content ?? "").slice(0, 160);
  const razon = `El cliente pidió tiempo: «${frase}»`;
  await sql`
    update conversations set follow_up_reason = ${razon}, follow_up_reason_cycle = current_cycle, updated_at = now()
    where id = ${conversation.id}
  `;
  // La fecha que dio él, si dijo «la próxima semana»; si no, unos días.
  const desde = ultimo?.created_at ?? now;
  const proximaSemana = /\b(?:la\s+)?(?:pr[oó]xima|otra|siguiente)\s+semana\b/i.test(frase);
  const objetivo = proximaSemana
    ? lunesSiguiente(desde)
    : new Date(desde.getTime() + reglas.diasHastaRetomar * 86_400_000);
  const dueAt = nextBusinessInstant(objetivo, { ...policy, neverOutsideHours: true }) ?? objetivo;
  const cotizacion = conversation.quote_number
    ? ` Tiene la cotización ${conversation.quote_number}${conversation.quote_total ? ` por $${Number(conversation.quote_total).toFixed(2)}` : ""}: escríbale con ese dato y el precio en efectivo o transferencia, y una pregunta concreta (¿se la separo?).`
    : " Escríbale con algo concreto (la llanta y su precio en efectivo) y una pregunta de sí o no.";
  await insertJob({
    conversationId: conversation.id, cycle: conversation.current_cycle, type: "advisor_review", channel: "advisor",
    dueAt, windowClosesAt: null,
    idempotencyKey: `plazo:${conversation.id}:${conversation.current_cycle}:${desde.toISOString()}`,
    payload: {
      plazoDelCliente: true,
      preview: `Revisar personalmente: ${razon}.${cotizacion} Nunca «quedo pendiente de su mensaje».`,
      reason: `${razon}. Pasó el plazo sin noticias: toca un solo contacto útil.`,
    },
  });
  console.log(`⏳ Conv ${conversation.id}: el cliente pidió tiempo; sin seguimientos automáticos, revisión del asesor el ${dueAt.toISOString()}.`);
}

/** El lunes de la semana que viene, 09:00 en Ecuador. */
function lunesSiguiente(desde: Date): Date {
  const local = new Date(desde.getTime() - 5 * 3_600_000);
  const dia = local.getUTCDay();
  const hasta = ((8 - dia) % 7) || 7;
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + hasta, 14, 0, 0));
}

async function hayCotizacionEnElCiclo(conversationId: number, cycle: number): Promise<boolean> {
  const [fila] = await sql<{ hay: boolean }[]>`
    select exists(select 1 from quotes where conversation_id = ${conversationId} and cycle = ${cycle}) as hay
  `;
  return Boolean(fila?.hay);
}

export function buildFollowUpPreview(
  conversation: ConversationForFollowUp,
  kind: FollowUpMessageKind = "in_window_first",
  opciones: ContextoDeOpciones = { optionsCount: null, preferenceAnswered: false, customerHasNoTireSize: false },
): string {
  return buildContextualFollowUpMessage({
    optionsCount: opciones.optionsCount,
    optionsList: opciones.optionsList ?? null,
    preferenceAnswered: opciones.preferenceAnswered,
    customerHasNoTireSize: opciones.customerHasNoTireSize,
    customerAskedPrice: opciones.customerAskedPrice,
    sinVisita: opciones.sinVisita ?? null,
    juegoEnSuMedida: opciones.juegoEnSuMedida ?? null,
    optionsEquivalentes: opciones.optionsEquivalentes ?? false,
    seguimientoConPregunta: opciones.seguimientoConPregunta ?? null,
    recomendada: opciones.recomendada ?? null,
    storeNames: nombresDeLocales(),
    selectedQuantity: cantidadValidaDeLaFicha(conversation.selected_quantity),
    name: conversation.name,
    stage: conversation.stage,
    tireSize: conversation.tire_size,
    selectedProductCode: conversation.selected_product_code,
    selectedProductLabel: etiquetaDelProducto(conversation.selected_product_code),
    nearestStore: conversation.nearest_store,
    customerCommitment: conversation.customer_commitment,
    visitDate: conversation.visit_date,
    visitTimeLabel: conversation.visit_time_label,
    visitaEnDiaCerrado: visitaEnDiaCerrado(storeHoursEnMemoria(), conversation.nearest_store, conversation.visit_date),
    storeLinks: mapasDelSeguimiento(conversation.nearest_store),
    quoteNumber: conversation.quote_number,
    activeDiscountAmount: conversation.active_discount_amount === null ? null : Number(conversation.active_discount_amount),
    activeDiscountCondition: conversation.active_discount_condition,
    activeDiscountFinalTotal: conversation.active_discount_final_total === null ? null : Number(conversation.active_discount_final_total),
  }, kind);
}

export async function cancelPendingFollowUps(
  conversationId: number,
  reason: string,
  cycle?: number,
): Promise<number> {
  const rows = await sql`
    update follow_up_jobs
    set status = 'cancelled', cancel_reason = ${reason}, executed_at = now(),
        locked_at = null, locked_by = null
    where conversation_id = ${conversationId}
      ${cycle === undefined ? sql`` : sql`and cycle = ${cycle}`}
      and status in ('scheduled', 'processing', 'blocked')
    returning id
  `;
  if (rows.length) emitLiveEvent("follow_up", conversationId);
  await sql`update follow_up_campaigns set status='cancelled', cancelled_at=now(), cancel_reason=${reason}
    where conversation_id=${conversationId}
      ${cycle === undefined ? sql`` : sql`and cycle=${cycle}`} and status='active'`;
  return rows.length;
}

async function insertJob(input: {
  conversationId: number;
  cycle: number;
  type: string;
  dueAt: Date;
  windowClosesAt: Date | null;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  channel?: string;
}): Promise<void> {
  await sql`
    insert into follow_up_jobs (
      conversation_id, cycle, type, channel, due_at, window_closes_at,
      idempotency_key, payload
    ) values (
      ${input.conversationId}, ${input.cycle}, ${input.type}, ${input.channel ?? "whatsapp"}, ${input.dueAt},
      ${input.windowClosesAt}, ${input.idempotencyKey},
      ${sql.json(input.payload as never)}
    ) on conflict (idempotency_key) do nothing
  `;
}

/**
 * ¿Este cliente ya recibió todos los seguimientos automáticos que permite la
 * política del negocio? (22-dic-2026). Lo usan el que programa y el que manda:
 * un plan armado antes, o con otra configuración, no se salta el tope. No
 * cuentan las campañas que autoriza un asesor ni los recordatorios de visita.
 */
export async function topeDeSeguimientos(conversationId: number): Promise<"tope_por_silencio" | "tope_por_cliente" | null> {
  const porSilencio = politica.seguimientos?.maximoPorSilencio;
  const porCliente = politica.seguimientos?.maximoPorCliente;
  if (porSilencio === undefined && porCliente === undefined) return null;
  const [fila] = await sql<{ total: number; silencio: number }[]>`
    select count(*)::int as total,
      count(*) filter (where a.created_at > coalesce(c.last_customer_message_at, '-infinity'::timestamptz))::int as silencio
    from follow_up_attempts a
    join follow_up_jobs j on j.id = a.job_id
    join conversations c on c.id = a.conversation_id
    where a.conversation_id = ${conversationId}
      and a.status in ('sent', 'delivered', 'read')
      and (j.type like 'in_window_%' or j.type like 'post_window_%')
  `;
  if (porCliente !== undefined && (fila?.total ?? 0) >= porCliente) return "tope_por_cliente";
  if (porSilencio !== undefined && (fila?.silencio ?? 0) >= porSilencio) return "tope_por_silencio";
  return null;
}

export async function scheduleConversationFollowUps(
  conversationId: number,
  now = new Date(),
): Promise<void> {
  await refreshConversationSummary(conversationId);
  const [conversation, policy] = await Promise.all([
    getConversationForFollowUp(conversationId),
    getFollowUpPolicy(),
    planAlDia(),
  ]);
  if (!conversation) return;
  if (
    !policy.enabled ||
    conversation.status !== "open" ||
    conversation.opted_out_at ||
    conversation.negative_sentiment_at ||
    !policy.enabledStages.includes(conversation.stage) ||
    !conversation.last_customer_message_at ||
    !conversation.last_assistant_message_at
  ) return;
  if (
    conversation.assigned_to === "bot" &&
    conversation.last_assistant_message_at < conversation.last_customer_message_at
  ) return;
  // EL RELOJ ES DEL CICLO ACTUAL (familia 4, 20-oct). La reapertura no toca
  // los `last_*`: un ciclo recién abierto, sin mensajes todavía, se veía como
  // un chat con la ventana de agosto vencida y el `advisor_review` nacía
  // vencido, pausando al bot en el mismo segundo en que el cliente volvía
  // (chat 4231). Un ciclo REABIERTO (la transición de reapertura es un hecho
  // guardado) en el que el cliente todavía no tiene mensajes no tiene plan que
  // armar. No se compara por hora: el mensaje que reabre lleva la hora de Meta,
  // anterior a la reapertura misma.
  // El cliente dijo «ya compré»: hasta que el asesor confirme si fue acá o en
  // otro lado no se le insiste (services/registroDeVentas.ts).
  const [porConfirmar] = await sql<{ si: boolean }[]>`
    select (compra_por_confirmar_cycle = current_cycle) as si from conversations where id = ${conversationId}
  `;
  if (porConfirmar?.si) return;
  const [cicloSinCliente] = await sql<{ vacio: boolean }[]>`
    select exists (
      select 1 from stage_transitions t
      where t.conversation_id = ${conversationId} and t.cycle = ${conversation.current_cycle} and t.from_stage is null
    ) and not exists (
      select 1 from messages m
      where m.conversation_id = ${conversationId} and m.cycle = ${conversation.current_cycle} and m.direction = 'inbound'
    ) as vacio
  `;
  if (cicloSinCliente?.vacio) return;
  // OJO: los `last_*_message_at` son de la CONVERSACIÓN, no del ciclo (la
  // reapertura no los toca). Sirven como «último mensaje del ciclo» solo porque
  // el guardia de arriba ya descartó el ciclo reabierto sin mensajes del
  // cliente: desde su primer entrante, el último mensaje de la conversación
  // es del ciclo actual. Si ese guardia se mueve, esto deja de ser cierto.
  const ultimoMensajeDeLaConversacion = conversation.last_assistant_message_at > conversation.last_customer_message_at
    ? conversation.last_assistant_message_at
    : conversation.last_customer_message_at;

  // EL CLIENTE QUE SE DESPIDIÓ NO RECIBE RECORDATORIOS (auditoría 2-6 sep,
  // familia A1: 16 seguimientos en 8 chats después de un «no gracias», un
  // «ya conseguí» o un «Callate»). El turno normal ya corta el plan cuando
  // reconoce el cierre; esta es la misma regla en la ÚNICA función que
  // programa, para que ninguna otra puerta (retomada, panel, worker) vuelva a
  // armarlo sobre una despedida.
  //
  // Desde el 20-oct es el dueño único (`porQueNoQuiereSeguimiento`): también
  // «opté por otro distribuidor», «cuando lo tenga me avisa», «yo le aviso» y
  // quien está fuera de Quito, que antes llegaban al Guardián.
  const sinSeguimiento = await porQueNoQuiereSeguimiento(conversationId, conversation.current_cycle);
  if (sinSeguimiento) {
    // Sprint 4: el plazo que pidió el cliente se cancela con todo lo demás
    // menos su propia revisión del asesor (si no, cada vuelta la mataría).
    const plazo = politica.seguimientos?.respetarPlazoDelCliente
      && (sinSeguimiento === "pidio_tiempo" || sinSeguimiento === "el_cliente_avisa");
    if (plazo) {
      await sql`
        update follow_up_jobs set status = 'cancelled', cancel_reason = ${`no_quiere_seguimiento:${sinSeguimiento}`},
          executed_at = now(), locked_at = null, locked_by = null
        where conversation_id = ${conversationId} and cycle = ${conversation.current_cycle}
          and status in ('scheduled', 'processing', 'blocked')
          and coalesce(payload->>'plazoDelCliente', '') = ''
      `;
      await registrarPlazoDelCliente(conversation, policy, now);
      emitLiveEvent("follow_up", conversationId);
      return;
    }
    await cancelPendingFollowUps(conversationId, `no_quiere_seguimiento:${sinSeguimiento}`, conversation.current_cycle);
    return;
  }
  const contextoOpciones = await contextoDeOpciones(conversationId, conversation.current_cycle, {
    tireSize: conversation.tire_size, cantidad: cantidadValidaDeLaFicha(conversation.selected_quantity),
  });

  const relevantAt = conversation.last_assistant_message_at.getTime() >= conversation.last_customer_message_at.getTime()
    ? conversation.last_assistant_message_at
    : conversation.last_customer_message_at;
  const base = `plan:${FOLLOW_UP_PLAN_VERSION}:${policyScheduleSignature(policy)}:${conversation.id}:${conversation.current_cycle}:${conversation.stage}:${relevantAt.toISOString()}`;
  const [existingPlan] = await sql<{ count: number }[]>`
    select count(*)::int as count from follow_up_jobs
    where conversation_id=${conversationId} and cycle=${conversation.current_cycle}
      and idempotency_key like ${`${base}:%`}
  `;
  if (existingPlan.count > 0) return;
  await sql`
    update follow_up_jobs set status = 'cancelled',
      cancel_reason = 'replaced_by_new_schedule', executed_at = now(),
      locked_at = null, locked_by = null
    where conversation_id = ${conversationId}
      and cycle = ${conversation.current_cycle}
      and status in ('scheduled', 'processing', 'blocked')
      and payload->>'campaignId' is null
      and idempotency_key not like ${`${base}:%`}
  `;

  if (conversation.assigned_to === "human") {
    const windowClosesAt = new Date(conversation.last_customer_message_at.getTime() + 24 * 60 * 60 * 1000);
    const dueAt = cuandoRevisaElAsesor({
      ventanaCierra: windowClosesAt, ultimoMensajeDelCiclo: ultimoMensajeDeLaConversacion, policy, now,
    });
    if (dueAt) await insertJob({
      conversationId, cycle: conversation.current_cycle, type: "advisor_review", channel: "advisor",
      dueAt, windowClosesAt,
      idempotencyKey: `${base}:advisor_review`,
      payload: { preview: buildFollowUpPreview(conversation, "advisor_review"), stage: conversation.stage, reason: "Conversación bajo control humano pendiente de respuesta" },
    });
    emitLiveEvent("follow_up", conversationId);
    return;
  }

  // El tope solo quita los mensajes al cliente: la revisión del asesor de más
  // abajo se agenda igual, y es él quien decide si le escribe.
  const tope = await topeDeSeguimientos(conversationId);
  const maximoPorSilencio = politica.seguimientos?.maximoPorSilencio ?? Infinity;
  const agendaCon = (firstDelayMinutes: number) => computeInWindowSchedule({
    lastCustomerMessageAt: conversation.last_customer_message_at!,
    lastRelevantBotMessageAt: conversation.last_assistant_message_at!,
    policy: { ...policy, firstDelayMinutes, maxInWindowAttempts: Math.min(policy.maxInWindowAttempts, maximoPorSilencio) },
    now,
  });
  // CUÁNTO ESPERAR lo puede estar probando Neumo, solo con cotización en mano.
  // La firma del plan (`base`) sigue saliendo de Ajustes a propósito: si llevara
  // el valor de la prueba, empezar o cerrar una reprogramaría chats que ya
  // recibieron su recordatorio y les llegaría dos veces.
  const espera = conversation.stage === "cotizacion_enviada" ? asignacion("hora_seguimiento", conversation.phone) : null;
  const deSiempre = agendaCon(policy.firstDelayMinutes);
  // Si con la espera nueva el recordatorio cae fuera de la ventana, sale a la hora de siempre: nunca se pierde.
  const conEspera = (valor: unknown) => {
    const agenda = typeof valor === "number" ? agendaCon(valor) : deSiempre;
    return agenda.firstDueAt ? agenda : deSiempre;
  };
  const schedule = conEspera(espera?.valor);
  if (espera?.prueba && !tope) {
    // De noche el horario de silencio puede dejar a los dos grupos a la misma
    // hora: ahí no se prueba nada, y contarlo escondería el efecto. El cliente
    // entra cuando sale el primero de los dos recordatorios.
    const horas = [espera.prueba.nuevo, espera.prueba.control].map((v) => conEspera(v).firstDueAt?.getTime());
    if (horas[0] && horas[1] && horas[0] !== horas[1]) {
      await anotarExposicion("hora_seguimiento", conversationId, conversation.phone, {
        desde: conversation.last_assistant_message_at, cuando: new Date(Math.min(horas[0], horas[1])),
      });
    }
  }
  if (schedule.firstDueAt && !tope) {
    await insertJob({
      conversationId,
      cycle: conversation.current_cycle,
      type: "in_window_first",
      dueAt: schedule.firstDueAt,
      windowClosesAt: schedule.windowClosesAt,
      idempotencyKey: `${base}:in_window_first`,
      // `preview` es el borrador determinístico (costo cero). La redacción con IA
      // se hace perezosamente: al enviar, o cuando el asesor aplasta «Generar».
      payload: { preview: buildFollowUpPreview(conversation, "in_window_first", contextoOpciones), stage: conversation.stage, aiPending: true },
    });
  }
  if (schedule.secondDueAt && !tope) {
    await insertJob({
      conversationId,
      cycle: conversation.current_cycle,
      type: "in_window_second",
      dueAt: schedule.secondDueAt,
      windowClosesAt: schedule.windowClosesAt,
      idempotencyKey: `${base}:in_window_second`,
      payload: { preview: buildFollowUpPreview(conversation, "in_window_second", contextoOpciones), stage: conversation.stage, aiPending: true },
    });
  }

  // Fuera de 24 h nunca se agenda automáticamente: un asesor debe autorizar
  // explícitamente la campaña de plantillas desde Oportunidades.
  const advisorDueAt = cuandoRevisaElAsesor({
    ventanaCierra: schedule.windowClosesAt, ultimoMensajeDelCiclo: ultimoMensajeDeLaConversacion, policy, now,
  });
  if (advisorDueAt) await insertJob({
    conversationId, cycle: conversation.current_cycle, type: "advisor_review", channel: "advisor",
    dueAt: advisorDueAt, windowClosesAt: schedule.windowClosesAt,
    idempotencyKey: `${base}:advisor_review`,
    payload: { preview: buildFollowUpPreview(conversation, "advisor_review"), stage: conversation.stage, reason: "Ventana de 24 horas agotada tras los seguimientos iniciales: requiere evaluación del asesor" },
  });
  emitLiveEvent("follow_up", conversationId);
}

/** Recalcula jobs pendientes cuando cambia horario o retrasos administrativos. */
export async function rescheduleActiveConversationPlans(now = new Date()): Promise<number> {
  const rows = await sql<{ id: number }[]>`
    select id from conversations
    where status='open' and opted_out_at is null and negative_sentiment_at is null
      and last_customer_message_at is not null and last_assistant_message_at is not null
      and (assigned_to='human' or last_assistant_message_at >= last_customer_message_at)
    order by updated_at desc
  `;
  for (const row of rows) await scheduleConversationFollowUps(Number(row.id), now);
  return rows.length;
}

export async function handleInboundFollowUpState(
  conversationId: number,
  text: string,
): Promise<{ optedOut: boolean; negative: boolean; requestedHuman: boolean }> {
  const optedOut = detectOptOut(text);
  const negative = optedOut || detectNegativeSentiment(text);
  // LA PALABRA SUELTA NO ES UN PEDIDO. El bot dice «se lo confirma el asesor en
  // tienda» en casi todos los turnos; con el detector viejo bastaba con que el
  // cliente lo repitiera para quedar en `assigned_to='human'` y pausa infinita.
  // Ver `domain/pideAsesor.ts` y la auditoría de los 151 clientes callados.
  // «Sí» a «¿Desea que le ayude… con un asesor?» también es pedirlo (F-06, chat
  // 720). La oferta se lee del HECHO guardado al enviarla (`ofrece_asesor`).
  // El último turno del bot (los salientes entre el mensaje anterior del cliente y este).
  const recientes = await sql<{ direction: string; ofrece: boolean | null }[]>`
    select direction, (metadata->>'ofrece_asesor')::boolean as ofrece from messages
    where conversation_id=${conversationId} and type <> 'note'
      and (direction='inbound' or author_kind='bot')
    order by created_at desc, id desc limit 12
  `;
  let i = 0;
  while (i < recientes.length && recientes[i].direction === "inbound") i++;
  let ofrecioAsesor = false;
  for (; i < recientes.length && recientes[i].direction !== "inbound"; i++) if (recientes[i].ofrece) ofrecioAsesor = true;
  const requestedHuman = pideUnAsesor(text) || aceptaElAsesor(text, ofrecioAsesor);
  // INFINITY SOLO PARA EL OPT-OUT.
  //
  // "No me escriban más" es consentimiento y no vence. Estar MOLESTO o pedir un
  // asesor no es pedir la baja, y con infinity el chat quedaba mudo para
  // siempre: devolverAlBotSiVencioLaPausa (la red del 8-ago) solo devuelve el
  // chat cuando la pausa VENCE. La decisión del negocio ya estaba tomada para
  // el handoff normal —"un chat olvidado que se queda mudo cuesta más que un
  // bot que retoma de más, y el asesor siempre puede volver a tomarlo desde el
  // panel"—; este camino se la había saltado, y le costó 151 clientes.
  const enHoras = (horas: number) => new Date(Date.now() + horas * 3_600_000);
  // El opt-out ya NO pausa para siempre (7-sep-2026): el consentimiento vive en
  // `opted_out_at` —que no vence y frena seguimientos, rescates y campañas—;
  // la pausa del bot es la misma del handoff. Con 'infinity', un cliente que
  // volvía a escribir días después no recibía nada, y ni el /restart lo
  // arreglaba (el de pruebas de Manuel, 7-sep). Si escribe de nuevo, le
  // contesta el asesor durante la pausa y después el bot.
  const pausaHasta = sql`${enHoras(config.pipeline.botPauseHours)}`;
  const pausaDelHandoff = enHoras(config.pipeline.botPauseHours);
  await sql.begin(async (tx) => {
    await tx`
      update follow_up_jobs set status = 'cancelled',
        cancel_reason = ${optedOut ? "customer_opt_out" : "customer_replied"},
        executed_at = now(), locked_at = null, locked_by = null
      where conversation_id = ${conversationId}
        and status in ('scheduled', 'processing', 'blocked')
    `;
    await tx`update follow_up_campaigns set status='cancelled', cancelled_at=now(),
      cancel_reason=${optedOut ? "customer_opt_out" : negative ? "negative_sentiment" : "customer_replied"}
      where conversation_id=${conversationId} and status='active'`;
    if (optedOut || negative) {
      await tx`
        update conversations set
          opted_out_at = case when ${optedOut} then now() else opted_out_at end,
          customer_opt_in = case when ${optedOut} then false else customer_opt_in end,
          negative_sentiment_at = case when ${negative} then now() else negative_sentiment_at end,
          bot_paused_until = ${pausaHasta},
          bot_paused_reason = ${optedOut ? "opt_out" : "molesto"},
          assigned_to = 'human', updated_at = now()
        where id = ${conversationId}
      `;
      const [conversation] = await tx<{ current_cycle: number }[]>`
        select current_cycle from conversations where id = ${conversationId}
      `;
      if (conversation) {
        const type = optedOut ? "customer_opt_out" : "negative_sentiment";
        await tx`
          insert into bot_alerts (
            conversation_id, cycle, type, priority, summary, exact_reason,
            suggested_action, dedupe_key
          ) values (
            ${conversationId}, ${conversation.current_cycle}, ${type}, 'critical',
            ${optedOut ? "Cliente solicitó no recibir mensajes" : "Cliente molesto o con sentimiento negativo"},
            ${text.slice(0, 500)},
            'Revisar personalmente y no enviar más mensajes automáticos.',
            ${`${conversationId}:${conversation.current_cycle}:${type}`}
          ) on conflict do nothing
        `;
      }
    }
    if (requestedHuman && !negative) {
      const [conversation] = await tx<{ current_cycle: number }[]>`
        update conversations set assigned_to = 'human', bot_paused_until = ${pausaDelHandoff},
          bot_paused_reason = 'pidio_asesor',
          follow_up_reason = 'Cliente pidió atención de un asesor y todavía requiere respuesta',
          follow_up_reason_cycle = current_cycle,
          updated_at = now() where id = ${conversationId} returning current_cycle
      `;
      if (conversation) await tx`
        insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key)
        values (${conversationId}, ${conversation.current_cycle}, 'human_requested', 'high',
          'Cliente solicitó atención humana', ${text.slice(0, 500)},
          'Abrir el ticket y responder dentro de la ventana de 24 horas.',
          ${`${conversationId}:${conversation.current_cycle}:human_requested`}) on conflict do nothing
      `;
    }
  });
  emitLiveEvent("follow_up", conversationId);
  if (requestedHuman || negative) {
    const [noticeContext] = await sql<{ current_cycle: number; name: string | null }[]>`
      select current_cycle, name from conversations where id=${conversationId}
    `;
    if (noticeContext) {
      const eventType = optedOut
        ? "customer_opt_out"
        : negative
          ? "negative_sentiment"
          : "human_requested";
      const title = optedOut
        ? "Cliente pidió detener los mensajes"
        : negative
          ? "Cliente molesto: requiere atención"
          : "Cliente pidió hablar con un asesor";
      const delivery = await notifyAdvisor({
        conversationId,
        cycle: noticeContext.current_cycle,
        eventType,
        dedupeKey: `${conversationId}:${noticeContext.current_cycle}:${eventType}`,
        title,
        reason: `Mensaje del cliente: “${text.slice(0, 300)}”`,
        action: optedOut
          ? "Revisar el caso sin enviar nuevos mensajes comerciales."
          : "Abrir el ticket y responder personalmente dentro de la ventana de 24 horas.",
      });
      if (delivery.sent) {
        emitLiveEvent("alert", conversationId, {
          icon: optedOut || negative ? "🛑" : "🙋",
          title,
          body: `${noticeContext.name ?? "Cliente"} · ${config.whatsapp.sellerName} fue notificado`,
        });
      } else if (delivery.skipped) {
        emitLiveEvent("sync", conversationId);
      }
    }
  }
  if (!negative) {
    const [state] = await sql<{ assigned_to: string }[]>`select assigned_to from conversations where id=${conversationId}`;
    if (requestedHuman || state?.assigned_to === "human") {
      await scheduleConversationFollowUps(conversationId);
    }
  }
  return { optedOut, negative, requestedHuman };
}

export async function ensureActiveConversationPlans(now = new Date()): Promise<number> {
  const rows = await sql<{ id: number }[]>`
    select c.id from conversations c
    where c.status = 'open' and c.opted_out_at is null and c.negative_sentiment_at is null
      and c.last_customer_message_at is not null and c.last_assistant_message_at is not null
      and (c.assigned_to = 'human' or c.last_assistant_message_at >= c.last_customer_message_at)
      -- Un ciclo reabierto sin mensajes del cliente todavía no tiene plan
      -- que armar (y sin este filtro ocuparía uno de los 50 lugares de cada
      -- vuelta, cada 5 s). Ver scheduleConversationFollowUps.
      and not (
        exists (
          select 1 from stage_transitions t where t.conversation_id = c.id
            and t.cycle = c.current_cycle and t.from_stage is null
        )
        and not exists (
          select 1 from messages m where m.conversation_id = c.id
            and m.cycle = c.current_cycle and m.direction = 'inbound'
        )
      )
      and (
        exists (
          select 1 from follow_up_jobs legacy where legacy.conversation_id = c.id
            and legacy.cycle = c.current_cycle and legacy.status in ('scheduled','processing','blocked')
            and legacy.idempotency_key like 'plan:v%:%'
            and legacy.idempotency_key not like 'plan:v5:%'
        )
        or (
          not exists (
            select 1 from follow_up_jobs j where j.conversation_id = c.id
              and j.cycle = c.current_cycle and j.status in ('scheduled','processing','blocked')
          )
          and not exists (
            select 1 from follow_up_jobs advisor where advisor.conversation_id = c.id
              and advisor.cycle = c.current_cycle and advisor.type = 'advisor_review'
          )
        )
      )
    order by c.updated_at desc limit 50
  `;
  for (const row of rows) await scheduleConversationFollowUps(Number(row.id), now);
  return rows.length;
}

export async function refreshConversationSummary(conversationId: number): Promise<void> {
  const [context] = await sql<{
    current_cycle: number;
    tire_size: string | null;
    vehicle: string | null;
    selected_product_code: string | null;
    customer_commitment: string | null;
    follow_up_reason: string | null;
    last_owner_message: string | null;
  }[]>`
    select c.current_cycle, c.tire_size, c.vehicle, c.selected_product_code,
      case when c.customer_commitment_cycle=c.current_cycle then c.customer_commitment end as customer_commitment,
      case when c.follow_up_reason_cycle=c.current_cycle then c.follow_up_reason end as follow_up_reason,
      (select m.content from messages m where m.conversation_id=c.id and m.cycle=c.current_cycle
        and m.author_kind='owner' and m.type='text' order by m.created_at desc, m.id desc limit 1) as last_owner_message
    from conversations c where c.id = ${conversationId}
  `;
  if (!context) return;
  const [lastInbound, quote] = await Promise.all([
    sql<{ id: number; content: string }[]>`
      select id, content from messages
      where conversation_id = ${conversationId} and cycle = ${context.current_cycle}
        and direction = 'inbound'
      order by created_at desc, id desc limit 1
    `,
    sql<{ items: unknown }[]>`
      select items from quotes where conversation_id = ${conversationId}
        and cycle = ${context.current_cycle}
      order by created_at desc, id desc limit 1
    `,
  ]);
  const need = [context.tire_size, context.vehicle].filter(Boolean).join(" · ");
  const latest = lastInbound[0]?.content.trim().replace(/\s+/g, " ").slice(0, 180) ?? "";
  const summary = [
    need ? `Cliente busca llantas para ${need}.` : "Cliente mantiene una consulta comercial abierta.",
    latest ? `Último mensaje: ${latest}` : "Aún no hay un mensaje reciente para resumir.",
  ].join(" ");
  const rawItems = Array.isArray(quote[0]?.items) ? quote[0].items : [];
  const options = rawItems
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const value = item as Record<string, unknown>;
      return String(value.code ?? value.description ?? value.descripcion ?? "").trim() || null;
    })
    .filter((value): value is string => Boolean(value));
  const selectedOption = context.selected_product_code ?? inferProductCode(context.last_owner_message);
  await sql`
    insert into conversation_summaries (
      conversation_id, cycle, summary, customer_need, options_discussed,
      selected_option, customer_commitment, follow_up_reason, generated_at, source_message_id
    ) values (
      ${conversationId}, ${context.current_cycle}, ${summary}, ${need || null},
      ${sql.json(options)}, ${selectedOption}, ${context.customer_commitment},
      ${context.follow_up_reason}, now(), ${lastInbound[0]?.id ?? null}
    ) on conflict (conversation_id, cycle) do update set
      summary = excluded.summary, customer_need = excluded.customer_need,
      options_discussed = excluded.options_discussed, selected_option = excluded.selected_option,
      customer_commitment = excluded.customer_commitment,
      follow_up_reason = excluded.follow_up_reason, generated_at = excluded.generated_at,
      source_message_id = excluded.source_message_id
  `;
}

/**
 * Crea las alertas que se deducen del estado (ventana por cerrar, seguimientos
 * sin respuesta, visita no confirmada). Corre en cada vuelta del worker, cada
 * pocos segundos, y casi siempre no inserta nada: los `dedupe_key` con
 * `on conflict do nothing` hacen que la misma alerta se cree una sola vez.
 *
 * Por eso el aviso en vivo va **condicionado a que algo se haya insertado de
 * verdad**. Avisar en cada vuelta convertía el hub en una alarma cada 5 s
 * anunciando alertas que ya estaban ahí desde hace horas.
 */
export async function reconcileFollowUpAlerts(now = new Date()): Promise<void> {
  const policy = await getFollowUpPolicy();
  const nuevas: number[] = [];
  // La ventana de 24 h de WhatsApp cerrándose NO es un error: es el reloj de
  // Meta corriendo, pasa en cada conversación que el cliente deja enfriar y no
  // hay nada que arreglar. Se creaba una alerta por cada una y el tab Errores
  // vivía con decenas de filas que nadie podía resolver, así que el asesor
  // dejó de mirarlo. El dato sigue disponible donde sirve — `ventanaCierraEn`
  // en la ficha y el contador del seguimiento — sólo deja de ser una alerta.
  // Esto además limpia las que quedaron abiertas de antes.
  await sql`
    update bot_alerts set status = 'resolved', resolved_at = now()
    where type = 'window_closing' and status in ('open', 'snoozed')
  `;
  nuevas.push((await sql`
    insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key)
    select c.id, c.current_cycle, 'two_follow_ups_no_reply', 'high',
      'Dos seguimientos sin respuesta',
      'Se agotaron los intentos iniciales sin una nueva respuesta del cliente.',
      'Asignar a un asesor; no continuar enviando indefinidamente.',
      c.id || ':' || c.current_cycle || ':two_follow_ups_no_reply'
    from conversations c
    where c.status = 'open' and (
      select count(*) from follow_up_jobs j where j.conversation_id = c.id
        and j.cycle = c.current_cycle and j.status = 'sent'
    ) >= 2 and not exists (
      select 1 from messages m where m.conversation_id = c.id and m.cycle = c.current_cycle
        and m.direction = 'inbound' and m.created_at > (
          select max(j.executed_at) from follow_up_jobs j where j.conversation_id = c.id and j.cycle = c.current_cycle and j.status = 'sent'
        )
    )
    -- F-06 / N6 (chat 1456, solo Competimotor): con la visita confirmada para hoy
    -- o un día que no pasó, dos seguimientos sin respuesta no son un cliente
    -- perdido: el cliente ya dijo cuándo viene.
    and not (${politica.casosSueltosF06 === true} and c.visit_date is not null
      and (c.visit_date at time zone 'America/Guayaquil')::date >= (${now}::timestamptz at time zone 'America/Guayaquil')::date)
    on conflict do nothing
  `).count);
  nuevas.push((await sql`
    insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key)
    select c.id, c.current_cycle,
      case when c.last_customer_message_at <= ${new Date(now.getTime() - policy.recommendCloseDays * 86_400_000)} then 'recommend_close_lost' else 'advisor_follow_up' end,
      case when c.last_customer_message_at <= ${new Date(now.getTime() - policy.recommendCloseDays * 86_400_000)} then 'high' else 'medium' end,
      case when c.last_customer_message_at <= ${new Date(now.getTime() - policy.recommendCloseDays * 86_400_000)} then 'Recomendar cierre como Perdido' else 'Tarea de seguimiento para asesor' end,
      'Conversación abierta sin respuesta durante varios días.',
      case when c.last_customer_message_at <= ${new Date(now.getTime() - policy.recommendCloseDays * 86_400_000)} then 'Revisar y decidir manualmente; nunca cerrar automáticamente.' else 'Asignar a un asesor y revisar el contexto.' end,
      c.id || ':' || c.current_cycle || ':' || case when c.last_customer_message_at <= ${new Date(now.getTime() - policy.recommendCloseDays * 86_400_000)} then 'recommend_close_lost' else 'advisor_follow_up' end
    from conversations c where c.status = 'open' and c.last_customer_message_at is not null
      and c.last_customer_message_at <= ${new Date(now.getTime() - policy.advisorAlertDays * 86_400_000)}
    on conflict do nothing
  `).count);
  nuevas.push((await sql`
    insert into bot_alerts (conversation_id, cycle, type, priority, summary, exact_reason, suggested_action, dedupe_key)
    select c.id, c.current_cycle, 'visit_not_confirmed', 'high',
      'Cliente prometió visitar y no confirmó', 'La fecha de visita registrada ya pasó.',
      'Contactar sólo si la ventana está abierta o mediante plantilla aprobada.',
      c.id || ':' || c.current_cycle || ':visit_not_confirmed'
    from conversations c where c.status = 'open' and c.visit_date is not null
      -- El DÍA de la visita ya terminó (en Quito), no la hora de relleno que
      -- lleva visit_date: a las 12:37 del mismo sábado todavía puede venir (6145).
      and (c.visit_date at time zone 'America/Guayaquil')::date < (${now}::timestamptz at time zone 'America/Guayaquil')::date
      -- F-06 / N6 (chat 1456, solo Competimotor): «Ya estoy aquí afuera» el día de
      -- la visita es venir. Si el cliente escribió ese día (o después), la visita
      -- no quedó «sin confirmar».
      and not (${politica.casosSueltosF06 === true} and exists (
        select 1 from messages m where m.conversation_id = c.id and m.direction = 'inbound'
          and (m.created_at at time zone 'America/Guayaquil')::date >= (c.visit_date at time zone 'America/Guayaquil')::date
      ))
    on conflict do nothing
  `).count);
  if (nuevas.some((cantidad) => cantidad > 0)) emitLiveEvent("alert");
  await avisarVentanasPorCerrar(now);
  // Reactivación automática (checklist v3, R-27): apagada no hace nada, y mira a
  // lo sumo cada diez minutos. Se importa acá porque ese servicio importa este.
  const { latidoDeReactivacionAutomatica } = await import("./reactivacionAutomatica.js");
  await latidoDeReactivacionAutomatica(now);
}

/** Con cuánta antelación se avisa que la ventana de 24 h se está cerrando. */
const AVISO_VENTANA_MS = 4 * 60 * 60 * 1000;
const VENTANA_MS = 24 * 60 * 60 * 1000;

/**
 * Aviso al asesor de local: quedan pocas horas de ventana en un chat vivo.
 *
 * Ojo con la historia, porque parece una vuelta atrás y no lo es. El 6-ago se
 * quitó la alerta `window_closing` del tab Errores: se creaba en CADA
 * conversación que el cliente dejaba enfriar, el contador marcaba decenas y
 * Manuel dejó de mirarlo. Eso sigue igual — aquí no se crea ninguna alerta.
 *
 * Lo que vuelve es otra cosa: un WhatsApp, solo al rol `asesor`, solo en chats
 * con la venta viva (cotización enviada o seguimiento) y una sola vez por
 * ventana. Para quien atiende el local eso no es ruido, es su trabajo del día:
 * pasadas las 24 h ya no se le puede escribir texto libre y hay que esperar a
 * que el cliente vuelva solo — que casi nunca vuelve.
 *
 * Si nadie tiene ese rol no se consulta nada: esta función corre en cada vuelta
 * del worker, cada pocos segundos.
 */
async function avisarVentanasPorCerrar(now: Date): Promise<void> {
  const destinatarios = await asesoresActivos({ evento: "ventana_por_cerrar" });
  if (!destinatarios.length) return;
  const candidatos = await sql<{
    id: number; cycle: number; last_customer_message_at: Date;
  }[]>`
    select c.id, c.current_cycle as cycle, c.last_customer_message_at
    from conversations c
    where c.status = 'open'
      and c.stage in ('cotizacion_enviada', 'seguimiento_venta')
      and c.last_customer_message_at is not null
      and c.last_customer_message_at <= ${new Date(now.getTime() - (VENTANA_MS - AVISO_VENTANA_MS))}
      and c.last_customer_message_at > ${new Date(now.getTime() - VENTANA_MS)}
    order by c.last_customer_message_at
    limit 20
  `;
  for (const fila of candidatos) {
    const cierra = new Date(fila.last_customer_message_at.getTime() + VENTANA_MS);
    const horas = Math.max(1, Math.round((cierra.getTime() - now.getTime()) / 3_600_000));
    await notifyAdvisor({
      conversationId: Number(fila.id),
      cycle: fila.cycle,
      // La hora del último mensaje del cliente identifica la ventana: cuando él
      // vuelve a escribir empieza otra, y esa sí merece su propio aviso.
      dedupeKey: `${fila.id}:${fila.cycle}:ventana_por_cerrar:${fila.last_customer_message_at.toISOString()}`,
      eventType: "ventana_por_cerrar",
      title: `Quedan ~${horas} h para escribirle`,
      reason: "El cliente no escribe desde hace casi 24 h y la ventana de WhatsApp está por cerrarse.",
      action: "Escríbele ahora desde el chat. Después solo se le puede mandar una plantilla aprobada.",
    });
  }
}

export async function claimDueFollowUpJobs(input: {
  workerId?: string;
  now?: Date;
  limit?: number;
  leaseMinutes?: number;
} = {}): Promise<FollowUpJob[]> {
  const workerId = input.workerId ?? randomUUID();
  const now = input.now ?? new Date();
  const limit = input.limit ?? 10;
  const leaseMinutes = input.leaseMinutes ?? 5;
  return sql.begin(async (tx) => {
    await tx`
      update follow_up_jobs set status = 'scheduled', locked_at = null, locked_by = null
      where status = 'processing'
        and locked_at < ${new Date(now.getTime() - leaseMinutes * 60_000)}
    `;
    const rows = await tx<FollowUpJob[]>`
      with due as (
        select id from follow_up_jobs
        where status = 'scheduled' and due_at <= ${now}
        order by due_at, id
        for update skip locked
        limit ${limit}
      )
      update follow_up_jobs jobs
      set status = 'processing', locked_at = ${now}, locked_by = ${workerId}
      from due where jobs.id = due.id
      returning jobs.*
    `;
    return rows;
  });
}

export async function markFollowUpJobCancelled(jobId: number, reason: string): Promise<void> {
  await sql`
    update follow_up_jobs set status = 'cancelled', cancel_reason = ${reason},
      executed_at = now(), locked_at = null, locked_by = null
    where id = ${jobId}
  `;
}

export async function getFollowUpJobContext(jobId: number) {
  const [row] = await sql<
    (ConversationForFollowUp & {
      job_id: number;
      job_cycle: number;
      job_type: string;
      job_channel: string;
      job_status: FollowUpJobStatus;
      job_payload: Record<string, unknown>;
      window_closes_at: Date | null;
      attempt_count: number;
    })[]
  >`
    select c.*, q.quote_number, q.total as quote_total, s.summary,
      d.discount_amount_cents::numeric / 100 as active_discount_amount,
      d.condition_text as active_discount_condition,
      d.final_total_cents::numeric / 100 as active_discount_final_total,
      j.id as job_id, j.cycle as job_cycle, j.type as job_type,
      j.status as job_status, j.payload as job_payload,
      j.window_closes_at, j.attempt_count, j.channel as job_channel
    from follow_up_jobs j
    join conversations c on c.id = j.conversation_id
    left join lateral (
      select quote_number, total from quotes where conversation_id = c.id and cycle = c.current_cycle
      order by created_at desc limit 1
    ) q on true
    left join conversation_summaries s on s.conversation_id = c.id and s.cycle = c.current_cycle
    left join lateral (
      select discount_amount_cents, condition_text, final_total_cents
      from discount_offers where conversation_id = c.id and cycle = c.current_cycle
        and status in ('approved','offered','accepted') and (expires_at is null or expires_at > now())
      order by created_at desc limit 1
    ) d on true
    where j.id = ${jobId}
  `;
  return row ?? null;
}

export type FollowUpJobContext = NonNullable<Awaited<ReturnType<typeof getFollowUpJobContext>>>;

/** Los tipos de job que se redactan con IA; el resto usa texto fijo o plantilla de Meta. */
const AI_COPY_KIND: Record<string, FollowUpMessageKind> = {
  in_window_first: "in_window_first",
  in_window_second: "in_window_second",
};

export function followUpJobCopyKind(jobType: string): FollowUpMessageKind | null {
  return AI_COPY_KIND[jobType] ?? null;
}

function jobCopyContext(context: FollowUpJobContext) {
  const raw = context as unknown as Record<string, unknown>;
  const commitmentCycle = raw.customer_commitment_cycle;
  return {
    name: context.name,
    stage: context.stage,
    tireSize: context.tire_size,
    selectedProductCode: context.selected_product_code,
    selectedProductLabel: etiquetaDelProducto(context.selected_product_code),
    selectedQuantity: cantidadValidaDeLaFicha(context.selected_quantity),
    nearestStore: context.nearest_store,
    customerCommitment: commitmentCycle === context.current_cycle ? context.customer_commitment : null,
    visitDate: context.visit_date,
    visitTimeLabel: context.visit_time_label,
    storeLinks: mapasDelSeguimiento(context.nearest_store),
    storeNames: nombresDeLocales(),
    quoteNumber: context.quote_number,
    activeDiscountAmount: context.active_discount_amount === null ? null : Number(context.active_discount_amount),
    activeDiscountCondition: context.active_discount_condition,
    activeDiscountFinalTotal: context.active_discount_final_total === null ? null : Number(context.active_discount_final_total),
    summary: context.summary,
  };
}

/** El hecho que un seguimiento deja en su mensaje cuando la plantilla llevó la lista con precios. */
export interface ListaConPrecios { codigos: Array<string | null | undefined>; cantidad: number }

const enMinuscula = (pregunta: string) => pregunta.replace(/^¿\p{L}/u, (c) => c.toLowerCase());

/**
 * Devuelve el texto definitivo del seguimiento, redactándolo con IA solo si
 * todavía está pendiente (`aiPending`). El resultado se persiste en el payload
 * para que un reintento —o el worker, después de que el asesor usara «Generar»—
 * no vuelva a pagar la llamada al modelo.
 */
export async function ensureFollowUpJobCopy(input: {
  context: FollowUpJobContext;
  policy: FollowUpPolicy;
  force?: boolean;
  /** El reloj del trabajo. Ver `generateFollowUpCopy`. */
  now?: Date;
}): Promise<{ text: string; generated: boolean; listaConPrecios?: ListaConPrecios | null }> {
  const { context, policy, force = false, now = new Date() } = input;
  const stored = String(context.job_payload.preview ?? "").trim();
  const kind = followUpJobCopyKind(context.job_type);
  // Un texto ya guardado puede decir «le esperamos el jueves» de antes de que el
  // negocio cargara ese jueves como cerrado: se vuelve a armar.
  const enDiaCerrado = visitaEnDiaCerrado(await getStoreHours(), context.nearest_store, context.visit_date);
  if (!kind || (!context.job_payload.aiPending && !force && !enDiaCerrado)) {
    return { text: stored, generated: false, listaConPrecios: (context.job_payload.listaConPrecios as ListaConPrecios | null | undefined) ?? null };
  }
  const copyContext = {
    ...jobCopyContext(context),
    visitaEnDiaCerrado: enDiaCerrado,
    ...(await contextoDeOpciones(context.id, context.current_cycle, {
      tireSize: context.tire_size, cantidad: cantidadValidaDeLaFicha(context.selected_quantity),
    }, now)),
  };
  // Al modelo, los hechos SIN los links: las URLs de Maps son exactamente el
  // tipo de string que un LLM copia mal, y una mutilada en el chat es peor
  // que ninguna. El bloque canónico lo pega `conMapasPegados` después, sobre
  // el texto final.
  // Compra a distancia: el texto fijo ya dice lo único que corresponde (pago y
  // envío con el asesor). Redactarlo con IA era invitarla a hablar de la visita.
  // Sprint 4: los dos seguimientos distintos de Competimotor son texto fijo
  // con precio y pregunta de sí/no; la redacción con IA no puede llevar
  // precios (`isSafeCopy`) y volvía a la lista o al «quedo pendiente». SOLO
  // cuando la plantilla de verdad armó uno de esos dos (lo anota la rama, no se
  // adivina): pedir la medida, la visita, etc. se siguen redactando con IA.
  const conPregunta: SalidaDelSeguimiento = {};
  const textoConPregunta = copyContext.seguimientoConPregunta
    ? buildContextualFollowUpMessage(copyContext, kind, now, conPregunta)
    : null;
  // Neumo prueba el primer recordatorio de quien ya tiene su cotización y todavía
  // no dio día. Quién entra se decide ANTES de mirar qué texto le toca.
  const entraEnLaPrueba = kind === "in_window_first" && context.stage === "cotizacion_enviada"
    && !copyContext.sinVisita && !enDiaCerrado && !context.visit_date && !copyContext.customerCommitment
    && context.active_discount_amount === null;
  if (entraEnLaPrueba) await anotarExposicion("texto_seguimiento", context.id, context.phone);
  const probado = entraEnLaPrueba ? asignacion("texto_seguimiento", context.phone).valor : null;
  const copy = copyContext.sinVisita === "compra_a_distancia"
    ? { text: buildContextualFollowUpMessage(copyContext, kind, now), source: "determinista_compra_a_distancia" }
    // Que el local cierra es un hecho: no se deja a la redacción con IA.
    : enDiaCerrado
      ? { text: buildContextualFollowUpMessage(copyContext, kind, now), source: "determinista_dia_cerrado" }
    : typeof probado === "string"
      ? {
          text: rellenar(probado, {
            medida: context.tire_size ? ` ${context.tire_size}` : "",
            pregunta_visita: context.nearest_store ? `¿qué día le queda mejor pasar por *${context.nearest_store}*?` : enMinuscula(PREGUNTA_DE_LOCAL),
          }),
          source: "neumo",
        }
    : conPregunta.conPreguntaDeSiNo && textoConPregunta
      ? { text: textoConPregunta, source: "determinista_pregunta_si_no" }
    : await generateFollowUpCopy(
      { ...copyContext, storeLinks: undefined },
      kind,
      policy.stagePrompts?.[context.stage],
      now,
    );
  const text = conMapasPegados(copy.text.trim() || stored, copyContext, kind);
  // EL HECHO «salió la lista con precios»: se decide acá, donde se sabe qué
  // rama de la plantilla se usó, y viaja al mensaje enviado. Una redacción con
  // IA nunca lleva precios (`isSafeCopy`), así que solo cuenta la plantilla.
  const salida: { conLista?: boolean } = {};
  buildContextualFollowUpMessage(copyContext, kind, now, salida);
  const listaConPrecios = copy.source === "fallback" && salida.conLista && copyContext.optionsList
    ? { codigos: copyContext.optionsList.lista.map((l) => l.codigo).filter(Boolean), cantidad: copyContext.optionsList.cantidad }
    : null;
  await sql`
    update follow_up_jobs
    set payload = payload
      || jsonb_build_object('preview', ${text}::text, 'aiPending', false,
                            'copySource', ${copy.source}::text, 'aiGeneratedAt', now(),
                            'listaConPrecios', ${sql.json(listaConPrecios as never)})
    where id = ${context.job_id}
  `;
  return { text, generated: true, listaConPrecios };
}

/** Genera el texto bajo demanda desde el panel (botón «Generar»). */
export async function generateFollowUpJobCopyById(
  jobId: number,
  force = true,
): Promise<{ text: string; generated: boolean } | null> {
  const context = await getFollowUpJobContext(jobId);
  if (!context) return null;
  if (!followUpJobCopyKind(context.job_type)) return { text: String(context.job_payload.preview ?? ""), generated: false };
  const policy = await getFollowUpPolicy();
  const result = await ensureFollowUpJobCopy({ context, policy, force });
  emitLiveEvent("follow_up", context.id);
  return result;
}

export async function createBotAlert(input: {
  conversationId: number;
  cycle: number;
  type: string;
  priority: "critical" | "high" | "medium" | "low";
  summary: string;
  exactReason: string;
  suggestedAction: string;
  dedupeKey: string;
}): Promise<void> {
  await sql`
    insert into bot_alerts (
      conversation_id, cycle, type, priority, summary, exact_reason,
      suggested_action, dedupe_key
    ) values (
      ${input.conversationId}, ${input.cycle}, ${input.type}, ${input.priority},
      ${input.summary}, ${input.exactReason}, ${input.suggestedAction}, ${input.dedupeKey}
    ) on conflict do nothing
  `;
  emitLiveEvent("alert", input.conversationId);
}
