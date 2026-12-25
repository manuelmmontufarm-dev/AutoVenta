import { totalQueSeFirma, type QuoteLine } from "./quotePdf.js";
import { business, config } from "../config.js";
import { negocio } from "../negocio/index.js";
import { identidadDeLaPieza } from "../negocio/identidad.js";
import type { CustomerCommitment } from "../domain/customerCommitment.js";
import { hayQueElegirLocal, LOCALES_COMO_ALTERNATIVA, type ExplicitStore } from "../domain/storeSelection.js";
import { sql } from "../db/client.js";
import { ensureCatalogReady, findByCode } from "./catalog.js";
import { faltanteDeCotizacion } from "./stockCorto.js";
import { recordatorioStockCorto } from "../domain/stockCorto.js";
import {
  appendMessage,
  logFunnelEvent,
  logQuoteArtifact,
  setStage,
  type Conversation,
} from "./conversations.js";
import { applicableBenefitTexts } from "./benefits.js";
import { composeBlocks } from "./quoteMessages.js";
import { buildStoreLinksBlockOnce } from "./storeLinks.js";
import { fraseDeAhorro } from "../domain/ahorro.js";
import { PREGUNTA_DE_CIERRE } from "../domain/preguntaPendiente.js";
import { ahorroVigente } from "./ahorroVigente.js";
import { rellenar } from "../domain/neumo.js";
import { textoDeNeumo } from "../domain/neumoPlan.js";
import { anotarExposicion } from "./neumoPlan.js";
import { brandProfilesForRender } from "./brandProfiles.js";
import { getPiecesConfig } from "./settings.js";
import { renderQuoteImage, renderVariasImage, toRenderLine } from "../render/quoteImage.js";
import { politica } from "../negocio/politica.js";
import { segundaLlantaDe, type SegundaLlanta } from "../domain/promocionDeTemporada.js";
import { sendImage } from "../wa/client.js";
import { textosDeRegalos } from "../domain/promociones.js";

interface StoredQuoteLine {
  code?: string;
  quantity?: number;
  brand?: string;
  design?: string;
  salePriceWithTax?: number;
  listPriceWithTax?: number;
  /** Black Friday: el precio de hoy (con el −25 %) de una línea firmada a lista. */
  precioSinPromoConIva?: number;
  segundaLlanta?: SegundaLlanta | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * La pieza reenviada con el Black Friday de HOY, no el del día en que se firmó.
 *
 * `segundaLlanta` se vuelve a sacar de `segundaLlantaDe` con el precio firmado:
 * una cotización de noviembre reenviada el 1-dic ya no lleva el 60 %. Si la
 * promo cambió, el total cambia solo por esa diferencia (el descuento del
 * asesor, si lo había, se conserva); si no cambió, los totales son los
 * guardados, al centavo.
 */
export function reenvioConPromoDeHoy(
  stored: StoredQuoteLine,
  totales: { subtotal: number; tax: number; total: number },
  ahora: Date = new Date(),
): { segundaLlanta: SegundaLlanta | null; precioConIva: number; subtotal: number; tax: number; total: number } {
  const quantity = Math.max(1, Number(stored.quantity ?? 1));
  const firmado = Number(stored.salePriceWithTax ?? 0);
  // La línea con Black Friday se firmó a LISTA (el 60 % reemplaza al −25 %):
  // sin la promo vuelve al precio de hoy, no se queda en la lista.
  const hoy = Number(stored.precioSinPromoConIva ?? firmado);
  const segundaLlanta = segundaLlantaDe(politica.promocionDeTemporada, stored.brand, quantity,
    { hoyConIva: hoy, listaConIva: Number(stored.listPriceWithTax ?? 0) || null }, ahora);
  const precioConIva = segundaLlanta ? segundaLlanta.precioNormalConIva : hoy;
  const lineaDe = (s: SegundaLlanta | null | undefined, unitario: number) => s?.totalConIva ?? round2(quantity * unitario);
  const antes = lineaDe(stored.segundaLlanta, firmado);
  const ahoraLinea = lineaDe(segundaLlanta, hoy);
  if (!(firmado > 0) || Math.abs(antes - ahoraLinea) < 0.005) return { segundaLlanta, precioConIva, ...totales };
  const total = round2(totales.total + ahoraLinea - antes);
  const subtotal = round2(total / (1 + business.taxRate));
  return { segundaLlanta, precioConIva, subtotal, tax: round2(total - subtotal), total };
}

export interface DirectSalesContext {
  conversation: Conversation;
  customerPhone: string;
  explicitStore?: ExplicitStore | null;
  commitment?: CustomerCommitment | null;
}

export function canUseDirectVisitRoute(input: {
  stage: Conversation["stage"];
  hasQuote: boolean;
  hasExplicitStore: boolean;
  hasCommitment: boolean;
  text: string;
}): boolean {
  // CON COTIZACIÓN, NO CON LA ETAPA (12-sep, conv 3, 17:28). Tras «Estoy en
  // Guayaquil» el clasificador movió el tablero a seguimiento sin cotización, y
  // «Yo el lunes voy a estar en quito» se anotó como visita confirmada y le
  // llegó al asesor «CONFIRMÓ VISITA · Sin cotización todavía». La etapa es
  // una lectura del modelo; la cotización es el hecho.
  if (!input.hasQuote) return false;
  if (!input.hasExplicitStore && !input.hasCommitment) return false;
  return !input.text.includes("?") && normalized(input.text).split(/\s+/).length <= 18;
}

const normalized = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Pedido conservador: no confunde "cotízame otra medida" con un reenvío. */
export function requestsQuoteResend(text: string): boolean {
  const value = normalized(text);
  const asksSend = /\b(?:reenvia|reenvie|reenvias|manda|mande|envia|envie|otra vez|de nuevo|nuevamente)\b|\botra\s+(?:foto|imagen)\b|\bno\s+(?:me\s+)?(?:llego|aparece)|\bno\s+(?:(?:la|lo)\s+)?veo\b/.test(value);
  const asksArtifact = /\b(?:foto|imagen|cotizacion|proforma|pdf)\b/.test(value);
  const changesOrder = /\b(?:otra medida|otra opcion|otras opciones|cambia|cambiar|diferente|compara|comparacion)\b/.test(value);
  return asksSend && asksArtifact && !changesOrder;
}

function dateLabel(value: Date): string {
  return value.toLocaleDateString("es-EC", {
    timeZone: "America/Guayaquil",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Re-renderiza la cotización existente; no crea número, quote ni precio nuevo. */
export async function resendLatestQuoteImage(
  conversationId: number,
  phone: string,
): Promise<string | null> {
  const [quote] = await sql<{
    id: number;
    quote_number: string;
    items: StoredQuoteLine[];
    subtotal: string | number;
    tax: string | number;
    total: string | number;
    created_at: Date;
  }[]>`
    select id, quote_number, items, subtotal, tax, total, created_at
    from quotes
    where conversation_id=${conversationId}
      and cycle=(select current_cycle from conversations where id=${conversationId})
    order by created_at desc limit 1
  `;
  const stored = quote?.items?.[0];
  if (!quote || !stored?.code) return null;

  await ensureCatalogReady();
  const product = findByCode(stored.code);
  if (!product) return null;
  const quantity = Math.max(1, Number(stored.quantity ?? 1));
  const line = await toRenderLine(product, quantity);
  // La pieza debe conservar el snapshot vendido aunque el catálogo cambie hoy.
  line.unitConIva = Number(stored.salePriceWithTax ?? line.unitConIva);
  line.pvpConIva = stored.listPriceWithTax == null ? line.pvpConIva : Number(stored.listPriceWithTax);
  const conPromo = reenvioConPromoDeHoy(
    stored,
    { subtotal: Number(quote.subtotal), tax: Number(quote.tax), total: Number(quote.total) },
  );
  line.segundaLlanta = conPromo.segundaLlanta;
  line.unitConIva = conPromo.precioConIva;
  const filename = `Cotizacion-${business.name.replace(/\s/g, "")}-${quote.quote_number}-reenvio.png`;
  // La pieza reenviada habla con la marca del local de la conversación (R-45).
  const [datosLocal] = await sql<{ nearest_store: string | null }[]>`
    select nearest_store from conversations where id=${conversationId}
  `;
  // Una proforma de varias medidas se reenvía con TODAS sus llantas (24-dic-2026).
  const guardadas = quote.items as Array<Record<string, unknown>>;
  const varias = guardadas.length > 1
    ? await Promise.all(guardadas.map(async (l) => {
        const suya = findByCode(String(l.code));
        if (!suya) return null;
        const linea = await toRenderLine(suya, Number(l.quantity) || 1);
        linea.segundaLlanta = (l.segundaLlanta ?? null) as typeof linea.segundaLlanta;
        return { linea, total: totalQueSeFirma(l as unknown as QuoteLine) };
      }))
    : null;
  if (varias?.some((l) => !l)) return null;
  const png = varias ? await renderVariasImage({
    number: quote.quote_number, dateLabel: dateLabel(quote.created_at),
    identidad: identidadDeLaPieza(negocio, datosLocal?.nearest_store ?? null),
    ...(await getPiecesConfig()), brandProfiles: await brandProfilesForRender(),
    lines: varias.map((l) => l!.linea), totales: varias.map((l) => l!.total),
    subtotal: Number(quote.subtotal), iva: Number(quote.tax), total: Number(quote.total),
  }) : await renderQuoteImage({
    number: quote.quote_number,
    dateLabel: dateLabel(quote.created_at),
    // Sin local elegido y con dos marcas, la pieza habla por las dos.
    identidad: identidadDeLaPieza(negocio, datosLocal?.nearest_store ?? null),
    ...(await getPiecesConfig()),
    brandProfiles: await brandProfilesForRender(),
    benefits: [...await applicableBenefitTexts({ brands: [product.brand], quantity }), ...textosDeRegalos(product)],
    lines: [line],
    subtotal: conPromo.subtotal,
    iva: conPromo.tax,
    total: conPromo.total,
  });
  const providerId = await sendImage(
    conversationId,
    phone,
    png,
    "Aquí está de nuevo su cotización 🏁",
    filename,
  );
  await appendMessage(conversationId, "assistant", `Cotización ${quote.quote_number} reenviada`, providerId, {
    type: "image",
    authorKind: "bot",
    status: "sent",
    metadata: { piece: "quote", filename, quoteNumber: quote.quote_number, resend: true },
  });
  await logQuoteArtifact({
    conversationId,
    quoteId: quote.id,
    kind: "quote",
    products: quote.items,
    filename,
    providerId,
  });
  await logFunnelEvent(conversationId, "respuesta_directa", { route: "quote_resend" });

  /**
   * La pieza reenviada dice «4 unidades cotizadas». Si hoy hay 3, este camino
   * estaba volviendo a prometer las 4 sin una palabra — y es un camino que NO
   * pasa por el agente ni por su tool, así que el candado de `tools.ts` no lo
   * cubre. Tres puertas para la misma cotización: las tres tienen que decir lo
   * mismo (ver `domain/stockCorto.ts`).
   */
  const corto = faltanteDeCotizacion({
    quote_number: quote.quote_number,
    total: quote.total,
    items: quote.items as Array<{ code?: string; quantity?: number }>,
  });
  return corto
    ? `Se la envié nuevamente 👆\n---\n${recordatorioStockCorto(corto.stockHoy, corto.cantidad)}`
    : "Se la envié nuevamente 👆";
}

function visitDateText(value: Date | null): string | null {
  return value?.toLocaleDateString("es-EC", {
    timeZone: "America/Guayaquil",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).replace(",", "") ?? null;
}

/**
 * Cómo se le devuelve la visita al cliente.
 *
 * Manda la fecha YA INTERPRETADA, no lo que él tecleó. Desde que el extractor
 * tolera faltas (26-ago), `customer_commitment` puede ser literalmente «X eso
 * el juebes», y esta ruta lo escupía de vuelta entre asteriscos como si fuera
 * la fecha: «Perfecto: *X eso el juebes en Depot Tire Quito Sur*». Repetirle su
 * propio typo formateado como dato es peor que no confirmar nada.
 *
 * Sin fecha devuelve null: el turno cae en la rama que confirma lo que sí se
 * sabe y pide el día que falta, en vez de dar por registrado lo que no está.
 */
function etiquetaDeVisita(visitDate: Date | null, franja: string | null): string | null {
  const dia = visitDateText(visitDate);
  if (!dia) return null;
  return franja?.trim() ? `${dia} ${franja.trim()}` : dia;
}

/**
 * Un tramo sin día («esta semana») sí se le repite al cliente; una frase entera
 * no. `customer_commitment` guarda lo que él escribió tal cual, y eso puede ser
 * un párrafo: devolvérselo entre asteriscos como si fuera el dato registrado es
 * lo que hacía esta ruta antes de que se le pusiera este filtro.
 */
function tramoBreve(crudo: string | null): string | null {
  const valor = crudo?.trim();
  if (!valor || valor.length > 30) return null;
  return /\b(?:semana|finde|fin de semana|manana|mañana|hoy)\b/i.test(
    valor.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
  ) ? valor : null;
}

export async function tryDirectSalesRoute(
  ctx: DirectSalesContext,
  text: string,
): Promise<string | null> {
  if (!config.openai.directSalesRoutesEnabled) return null;
  if (requestsQuoteResend(text)) {
    return resendLatestQuoteImage(ctx.conversation.id, ctx.customerPhone).catch((error) => {
      console.error("❌ Ruta directa de reenvío falló; continúa el agente:", error);
      return null;
    });
  }
  const [facts] = await sql<{
    nearest_store: string | null;
    visit_date: Date | null;
    visit_time_label: string | null;
    customer_commitment: string | null;
    has_quote: boolean;
  }[]>`
    select c.nearest_store, c.visit_date, c.visit_time_label, c.customer_commitment,
      exists(select 1 from quotes q where q.conversation_id=c.id and q.cycle=c.current_cycle) as has_quote
    from conversations c where c.id=${ctx.conversation.id}
  `;
  // El Kanban puede ir atrasado. Una cotización real es evidencia más fuerte
  // que la etapa para reconocer respuestas secas como "Martes 10 am".
  if (!canUseDirectVisitRoute({
    stage: ctx.conversation.stage,
    hasQuote: facts?.has_quote ?? false,
    hasExplicitStore: Boolean(ctx.explicitStore),
    // Con FECHA, no con cualquier compromiso. Desde que el extractor también
    // reconoce una hora suelta (26-ago), «X la tarde de 4 a 5 x yo soy de
    // probincia i ese día paso x ai» cuenta como compromiso — y esta ruta le
    // quitaba el turno al agente para contestarlo con una plantilla, perdiendo
    // el «si viene desde provincia, un asesor le atiende al llegar» que el bot
    // sí supo decir. Esta ruta es para la respuesta SECA con día («el jueves»);
    // lo demás lo contesta el vendedor.
    hasCommitment: Boolean(ctx.commitment?.visitDate),
    text,
  })) return null;
  const store = facts?.nearest_store ?? null;
  const visit = visitDateText(facts?.visit_date ?? null);
  const franja = facts?.visit_time_label?.trim() || null;
  const visitLabel = etiquetaDeVisita(facts?.visit_date ?? null, franja);
  const parcial = franja ?? tramoBreve(facts?.customer_commitment ?? null);
  // Con el local ya decidido va su link de Maps, una sola vez en toda la
  // conversación. Es el mensaje que un asesor tuvo que mandar a mano la noche
  // del 17-ago porque el bot había contestado la dirección escrita: el cliente
  // que acaba de elegir local es justo el que necesita cómo llegar.
  const mapa = store ? await buildStoreLinksBlockOnce(ctx.conversation.id, store, { soloDestacado: true }) : "";
  let reply: string;
  if (store && visitLabel) {
    // Las dos puertas dicen lo mismo: esta ruta NO pasa por el agente, así que
    // sin esto el cierre quedaba mudo justo por el camino más rápido.
    reply = composeBlocks(
      `Perfecto: *${visitLabel} en ${store}*. Ya quedó registrado para el asesor.\n\n${PREGUNTA_DE_CIERRE}`,
      mapa,
    );
  } else if (store && parcial) {
    // Sabemos el local y algo del cuándo, pero NO el día. Se confirma lo que hay
    // y se pide solo lo que falta: decir «ya quedó registrado» sin fecha es la
    // confirmación falsa que costó la visita del 24-ago.
    reply = composeBlocks(`Perfecto, le anoto *${parcial}* en *${store}*. ¿Qué día sería?`, mapa);
  } else if (store) {
    // Acaba de elegir local: es el turno de pedirle el día, y el que Joaquín
    // quiere «corto pero valioso» — con la cifra del descuento a la vista,
    // porque el número de plata es lo que hace que contesten. El descuento no
    // depende de que dé el día: ya está en el precio que la pieza imprime, así
    // que la frase dice lo que ES, no lo que ganaría. Ver `domain/ahorro.ts`.
    const ahorro = await ahorroVigente(ctx.conversation.id, ctx.conversation.current_cycle);
    // Es la misma pregunta que `buildVisitPlanQuestion`, y por donde más pasa:
    // si Neumo prueba otro motivo, tiene que probarlo también acá.
    const motivo = hayQueElegirLocal && facts?.has_quote ? textoDeNeumo("motivo_dia") : null;
    if (facts?.has_quote) await anotarExposicion("motivo_dia", ctx.conversation.id, ctx.customerPhone);
    reply = composeBlocks(
      // La confirmación y el mapa son el MISMO mensaje; la pregunta va sola en
      // el siguiente, que es lo que hace que la contesten.
      mapa ? `Perfecto, *${store}*.\n${mapa}` : `Perfecto, *${store}*.`,
      motivo !== null
        ? `¿Qué día cree que puede pasar? ${rellenar(motivo, { ahorro: ahorro ? fraseDeAhorro(ahorro) : null })}`.trimEnd() + " 📅"
        : ahorro
        ? `¿Qué día cree que puede pasar? Le aviso al asesor para que le tenga lista su cotización con ${fraseDeAhorro(ahorro)}. 📅`
        : "¿Qué día cree que puede pasar? Le aviso al asesor para que le atienda apenas llegue. 📅",
    );
  } else {
    reply = `Perfecto${visit ? `, registré su visita para ${visit}` : ""}. ${
      hayQueElegirLocal
        ? `¿Le queda mejor ${LOCALES_COMO_ALTERNATIVA}?`
        : "¿Qué día cree que puede pasar? 📅"
    }`;
  }
  await setStage(ctx.conversation.id, "seguimiento_venta", {
    actor: "customer",
    reason: "Local o fecha capturados por ruta determinística",
  });
  await logFunnelEvent(ctx.conversation.id, "respuesta_directa", { route: "visit_capture" });
  return reply;
}
