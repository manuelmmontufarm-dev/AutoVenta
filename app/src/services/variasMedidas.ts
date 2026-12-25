/**
 * EL PEDIDO DE VARIAS MEDIDAS, DE PUNTA A PUNTA (24-dic-2026).
 *
 * «necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola proforma» → los precios de
 * las dos; «si esas dos, las mas baratas» → UNA proforma con las dos y el total.
 * El pedido se lee siempre de los mensajes del CLIENTE (`domain/pedidoDeVariasMedidas.ts`).
 *
 * Tres puertas, un solo dueño:
 *  - `tryVariasMedidas`: la ruta directa (sin modelo);
 *  - `generar_cotizacion` con varios items, si la pide el vendedor;
 *  - `conLoQueElTextoFijoCalla`: el texto fijo de una herramienta no deja una medida en silencio.
 */
import { sql } from "../db/client.js";
import { buildTools, type AgentContext } from "../agent/tools.js";
import { business } from "../config.js";
import { medidaEstaPedida, medidasEnTexto } from "../domain/medidaPedida.js";
import { parseTireSize } from "../domain/tireSize.js";
import { minimoParaMostrar } from "../domain/stockCorto.js";
import { esAcuseSimple } from "../domain/ofertaAceptada.js";
import { efectivoDeLaLlanta } from "../domain/preciosPorPago.js";
import { preguntaAlgoMasQueElPrecio } from "../domain/objecionDePrecio.js";
import {
  cantidadPorCada, cuantasLlantas, eleccionPorMarca, hechoDelPedidoDeVarias, pedidoDeVariasMedidas, pideLaMasBarata, preciosDelPedido, respuestaAlPedido,
  type MedidaConOpciones, type OpcionDeLaMedida, type PedidoDeMedida,
} from "../domain/pedidoDeVariasMedidas.js";
import { politica } from "../negocio/politica.js";
import { hayQueElegirLocal } from "../domain/storeSelection.js";
import { renderVariasImage, toRenderLine, type RenderLine } from "../render/quoteImage.js";
import { soloLoDelTurno } from "../pipeline/corteDelTurno.js";
import { notifyAdvisor } from "./advisorNotifications.js";
import { applicableBenefitTexts, buildBenefitsBlockOnce } from "./benefits.js";
import { brandProfilesForRender } from "./brandProfiles.js";
import { ensureCatalogReady, findByCode, searchBySize } from "./catalog.js";
import { logFunnelEvent, setStage, updateConversationFacts, type Conversation } from "./conversations.js";
import { porQueNoPasaPorElLocal } from "./dondeEstaElCliente.js";
import { createBotAlert } from "./followUps.js";
import { lineaDeCotizacion } from "./lineaDeCotizacion.js";
import { appendMessage } from "./conversations.js";
import { precioDeAlternativa } from "./objecionDePrecio.js";
import type { RespuestaTecnica } from "../domain/respuestasTecnicas.js";
import { buildStoreChoiceBlocks, buildVisitPlanQuestion, composeBlocks } from "./quoteMessages.js";
import { cierreSinVisita } from "../domain/compraADistancia.js";
import { buildQuote, pngToQuotePdf, renderQuotePdf, totalQueSeFirma, type QuoteLine } from "./quotePdf.js";
import { logQuote } from "./conversations.js";
import { logQuoteArtifact } from "./conversations.js";
import { getPiecesConfig } from "./settings.js";
import { anotarExposicion } from "./neumoPlan.js";

const dinero = (v: number): string => `$${v.toFixed(2)}`;

/** Las llantas de cada medida que alcanzan para lo que pidió, de la más barata a la más cara. */
export function conOpciones(pedido: readonly PedidoDeMedida[]): MedidaConOpciones[] {
  return pedido.map((p) => {
    const size = parseTireSize(p.medida);
    const vistos = new Set<string>();
    const opciones: OpcionDeLaMedida[] = (size ? searchBySize(size) : [])
      .filter((i) => medidaEstaPedida(i.sizeLabel, [p.medida]) && i.availability !== "out"
        && i.stock >= minimoParaMostrar(p.cantidad) && i.minimumPriceWithTax > 0)
      .map((i) => {
        const efectivo = politica.ventaConDosPrecios === true ? efectivoDeLaLlanta(i) : null;
        const { unitario, total } = precioDeAlternativa(i, p.cantidad);
        return {
          codigo: i.code, marca: i.brand, diseno: i.design, unitario, total,
          ...(efectivo && efectivo < unitario ? { totalEfectivo: Math.round(efectivo * p.cantidad * 100) / 100 } : {}),
        };
      })
      .sort((a, b) => a.total - b.total)
      .filter((o) => {
        const llave = `${o.marca} ${o.diseno}`.toUpperCase();
        return vistos.has(llave) ? false : Boolean(vistos.add(llave));
      });
    return { ...p, opciones };
  });
}

interface PedidoVigente { pedido: PedidoDeMedida[]; enEsteTurno: boolean; mensajesDespues: number; yaCotizadas?: string[] }

/**
 * El pedido de varias medidas que sigue sobre la mesa: el de este mensaje, o el de
 * uno de sus tres anteriores si desde entonces no se cotizó ni escribió otra medida.
 */
export async function pedidoVigente(conversationId: number, cycle: number, texto: string): Promise<PedidoVigente | null> {
  const deAhora = pedidoDeVariasMedidas(texto);
  if (deAhora) return { pedido: deAhora, enEsteTurno: true, mensajesDespues: 0 };
  if (medidasEnTexto(texto).length) return null;
  const filas = await sql<{ content: string | null; created_at: Date; direction: string }[]>`
    select content, created_at, direction from messages
    where conversation_id=${conversationId} and cycle=${cycle} and direction in ('inbound', 'outbound') ${soloLoDelTurno()}
    order by created_at desc, id desc limit 40
  `;
  // El cliente parte el pedido en dos mensajes seguidos («quiero 2 de X» ⧸ «y 2 de Y»):
  // lo que escribió sin que el bot contestara en medio es UN solo turno.
  const turnos: Array<{ texto: string; desde: Date }> = [];
  let cortado = true;
  for (const m of filas) {
    if (m.direction !== "inbound") { cortado = true; continue; }
    if (!m.content) continue;
    const previo = turnos.at(-1);
    if (cortado || !previo) turnos.push({ texto: m.content, desde: m.created_at });
    else previo.texto = `${m.content}\n${previo.texto}`;
    cortado = false;
  }
  // El turno que se está contestando ya se leyó en `texto`.
  if (turnos.length && turnos[0].texto.split("\n").every((l) => texto.includes(l))) turnos.shift();
  for (const [i, m] of turnos.slice(0, 3).entries()) {
    const pedido = pedidoDeVariasMedidas(m.texto);
    if (!pedido) {
      if (medidasEnTexto(m.texto).length) return null;
      continue;
    }
    const [cotizada] = await sql<{ items: Array<{ code: string }> }[]>`
      select items from quotes where conversation_id=${conversationId} and cycle=${cycle} and created_at > ${m.desde}
      order by created_at desc limit 1
    `;
    // «mejor que sean 4 de cada una», ya cotizadas: las mismas llantas, todas, con la cantidad nueva.
    const cada = cantidadPorCada(texto);
    if (cotizada && cada && cotizada.items.length === pedido.length) {
      return { pedido: pedido.map((p) => ({ ...p, cantidad: cada })), enEsteTurno: false, mensajesDespues: 0, yaCotizadas: cotizada.items.map((l) => l.code) };
    }
    return cotizada ? null : { pedido, enEsteTurno: false, mensajesDespues: i };
  }
  return null;
}

/** El hecho para el vendedor y el Guardián, con los precios que puede decir. */
export async function hechoDelPedidoVigente(conversationId: number, cycle: number, texto: string): Promise<string | null> {
  const vigente = await pedidoVigente(conversationId, cycle, texto);
  return vigente ? hechoDelPedidoDeVarias(conOpciones(vigente.pedido)) : null;
}

export interface VariasMedidasContext { conversation: Conversation; customerPhone: string; customerName?: string }

/** La ruta directa. `cotizada`: salió la proforma (el turno sigue con la visita); si no, son los precios. */
export async function tryVariasMedidas(ctx: VariasMedidasContext, texto: string): Promise<{ texto: string; cotizada: boolean } | null> {
  const { id, current_cycle: cycle } = ctx.conversation;
  const vigente = await pedidoVigente(id, cycle, texto);
  if (!vigente || preguntaAlgoMasQueElPrecio(texto)) return null;
  await ensureCatalogReady();
  const pedido = conOpciones(vigente.pedido);
  // Con una medida sin llantas que mostrar lo cuenta el vendedor (y `conLoQueElTextoFijoCalla` no la deja en silencio).
  if (pedido.some((p) => !p.opciones.length)) return null;
  const lasMismas = vigente.yaCotizadas?.map((codigo, i) => pedido[i].opciones.find((o) => o.codigo === codigo));
  const porMarca = lasMismas?.every(Boolean) ? (lasMismas as OpcionDeLaMedida[]) : eleccionPorMarca(texto, pedido);
  const elegidas = porMarca ?? (
    pideLaMasBarata(texto) && (vigente.enEsteTurno || respuestaAlPedido(texto) === "cotizar")
      // Un «sí» pelado solo vale justo después de la pregunta.
      || (!vigente.enEsteTurno && respuestaAlPedido(texto) === "cotizar" && (vigente.mensajesDespues === 0 || !esAcuseSimple(texto)))
      ? pedido.map((p) => p.opciones[0]) : null);
  if (!elegidas) {
    if (!vigente.enEsteTurno) return null;
    console.log(`🧾 Conv ${id}: pedido de ${pedido.length} medidas; van los precios de todas.`);
    await logFunnelEvent(id, "respuesta_directa", { route: "varias_medidas_precios" }).catch(() => undefined);
    return { texto: preciosDelPedido(pedido), cotizada: false };
  }
  const tool = buildTools({
    conversation: ctx.conversation, customerPhone: ctx.customerPhone, customerName: ctx.customerName,
    currentUserText: texto, aceptoCotizacion: true, recomendacionEntregada: true,
  }).find((t) => t.function.name === "generar_cotizacion");
  if (!tool) return null;
  const salida = JSON.parse(await tool.execute({
    items: elegidas.map((o, i) => ({ code: o.codigo, cantidad: pedido[i].cantidad })), nombre_cliente: null,
  })) as { enviada?: boolean; mensaje_para_enviar?: string; error?: string };
  if (!salida.enviada || !salida.mensaje_para_enviar) {
    console.log(`↩️ Conv ${id}: la proforma de varias medidas no salió (${salida.error?.slice(0, 120)}); sigue el agente.`);
    return null;
  }
  await logFunnelEvent(id, "respuesta_directa", { route: "varias_medidas_proforma" }).catch(() => undefined);
  return { texto: salida.mensaje_para_enviar, cotizada: true };
}

export interface PiezasDelTurno {
  /** Dibuja, envía y dice si salió (`sendVisual` de las herramientas). */
  enviarImagen: (render: () => Promise<Buffer>, caption: string, filename: string, que: string) =>
    Promise<{ ok: boolean; providerId?: string; png?: Buffer; error?: string }>;
  enviarPdf: (pdf: Buffer, filename: string, caption: string) => Promise<string | undefined>;
  identidad: string | undefined;
  fecha: string;
}

/** UNA proforma con varias llantas y un solo total. Devuelve el JSON que lee el vendedor. */
export async function cotizarVarias(
  ctx: AgentContext, items: ReadonlyArray<{ code: string; cantidad: number }>, nombreCliente: string, piezas: PiezasDelTurno, incluirPdf = false,
): Promise<string> {
  const { id, current_cycle: cycle } = ctx.conversation;
  const error = (texto: string): string => JSON.stringify({ error: texto });
  const vigente = await pedidoVigente(id, cycle, ctx.currentUserText ?? "");
  await ensureCatalogReady();
  const productos = items.map((i) => ({ cantidad: i.cantidad, product: findByCode(i.code) }));
  if (!vigente) return error("Una cotización de varias llantas solo sale cuando el cliente pidió varias medidas. Cotiza UNA llanta (un solo item).");
  const lineasPedidas = vigente.pedido.map((p) => productos.find(({ product }) => product && medidaEstaPedida(product.sizeLabel, [p.medida])));
  if (productos.length !== vigente.pedido.length || lineasPedidas.some((l) => !l)) {
    return error(`El cliente pidió ${vigente.pedido.map((p) => `${p.cantidad} de ${p.medida}`).join(" y ")}: manda un item por cada medida, con el código de una llanta de ESA medida.`);
  }
  const lines: QuoteLine[] = [];
  const render: RenderLine[] = [];
  for (const [i, linea] of lineasPedidas.entries()) {
    const product = linea!.product!;
    // La cantidad es la que escribió el cliente, no la que recuerde el modelo.
    const cantidad = vigente.pedido[i].cantidad;
    if (product.availability === "out" || product.stock < minimoParaMostrar(cantidad)) {
      return error(`De ${product.brand} ${product.design} ${product.sizeLabel} no alcanza para las ${cantidad}: elige otra de esa medida.`);
    }
    const line = await lineaDeCotizacion(product, cantidad);
    lines.push(line);
    render.push({ ...await toRenderLine(product, cantidad), segundaLlanta: line.segundaLlanta });
  }
  // El total es la suma de lo que el cliente ve en cada renglón, al centavo.
  const totales = lines.map(totalQueSeFirma);
  const total = Math.round(totales.reduce((s, t) => s + t, 0) * 100) / 100;
  const subtotal = Math.round((total / (1 + business.taxRate)) * 100) / 100;
  const quote = { ...buildQuote(lines, nombreCliente, ctx.customerPhone), total, subtotal, tax: Math.round((total - subtotal) * 100) / 100 };
  // Los beneficios de la pieza son los que valen para TODAS sus llantas.
  const porLinea = await Promise.all(lines.map((l) => applicableBenefitTexts({ brands: [l.brand ?? ""], quantity: l.quantity })));
  const beneficios = porLinea[0].filter((b) => porLinea.every((lista) => lista.includes(b)));
  const base = `Cotizacion-${business.name.replace(/\s/g, "")}-${quote.number}`;
  const config = await getPiecesConfig();
  const visual = await piezas.enviarImagen(async () => renderVariasImage({
    ...config, number: quote.number, dateLabel: piezas.fecha, identidad: piezas.identidad,
    brandProfiles: await brandProfilesForRender(), benefits: beneficios,
    lines: render, totales, subtotal: quote.subtotal, iva: quote.tax, total: quote.total,
  }), "Cotización lista 🏁", `${base}.png`, `cotización ${quote.number}`);
  let filename = `${base}.png`;
  let providerId = visual.providerId;
  let pdfEnviado = false;
  if (!visual.ok || incluirPdf) {
    try {
      const pdf = visual.png ? await pngToQuotePdf(visual.png) : await renderQuotePdf(quote, piezas.identidad);
      const pdfId = await piezas.enviarPdf(pdf, `${base}.pdf`, "Su cotización 📄");
      pdfEnviado = true;
      if (!visual.ok) { filename = `${base}.pdf`; providerId = pdfId; }
    } catch (fallo) {
      console.error(`❌ PDF de cotización ${quote.number} falló:`, fallo);
    }
  }
  const salio = visual.ok || pdfEnviado;
  if (!salio) {
    await createBotAlert({
      conversationId: id, cycle, type: "send_error", priority: "critical",
      summary: `No se pudo enviar la cotización ${quote.number}`,
      exactReason: `Cotización ${quote.number} generada pero no se pudo enviar imagen ni PDF.`,
      suggestedAction: "Revisar el error y contactar al cliente desde el ticket.",
      dedupeKey: `${id}:${cycle}:quote_send_error:${quote.number}`,
    });
  }
  await appendMessage(id, "assistant", `Cotización ${quote.number} enviada por ${dinero(quote.total)}`, providerId, {
    type: visual.ok ? "image" : "pdf", authorKind: "bot", status: salio ? "sent" : "failed",
    metadata: {
      piece: "quote", filename, quoteNumber: quote.number,
      preciosMostrados: [...lines.map((l) => Number(l.salePriceWithTax)), ...totales, quote.total],
      ...(visual.error ? { renderError: visual.error } : {}),
    },
  });
  const saleNumber = `AV-${quote.number.replace(/^COT-/, "")}`;
  const quoteId = await logQuote(id, quote.lines, quote.subtotal, quote.tax, quote.total, quote.number, saleNumber);
  await updateConversationFacts(id, { selectedProductCode: lines[0].code, selectedQuantity: lines[0].quantity });
  await logQuoteArtifact({ conversationId: id, quoteId, kind: "quote", products: quote.lines, filename, providerId });
  await setStage(id, "cotizacion_enviada", { actor: "customer", reason: "Cliente confirmó varias medidas en una proforma" });
  const detalle = lines.map((l) => `${l.quantity} × ${l.brand} ${l.design} ${l.sizeLabel}`).join(" + ");
  const dedupeKey = `${id}:${cycle}:quote_created:${quote.number}`;
  await createBotAlert({
    conversationId: id, cycle, type: "quote_created", priority: "medium",
    summary: `Nueva cotización ${quote.number} por ${dinero(quote.total)}`, exactReason: detalle,
    suggestedAction: "Revisar la cotización y acompañar al cliente si pide ayuda o confirma visita.", dedupeKey,
  });
  await notifyAdvisor({
    conversationId: id, cycle, eventType: "quote_created", dedupeKey,
    title: `Nueva cotización ${quote.number}`, reason: detalle,
    action: "Revisar el ticket y dar seguimiento si el cliente necesita ayuda para concretar.",
    details: [`💵 Total: ${dinero(quote.total)}`, `🔖 Número de venta: ${saleNumber}`],
  });
  const incluye = politica.encabezadoDelIncluye
    ? await buildBenefitsBlockOnce(id, cycle, { brands: [...new Set(lines.map((l) => l.brand ?? ""))], quantity: Math.min(...lines.map((l) => l.quantity)) }).catch(() => "")
    : "";
  const sinVisita = await porQueNoPasaPorElLocal(id, cycle, ctx.currentUserText);
  // El mismo cierre que la cotización de una llanta: el local y, ya elegido, el día.
  const [ficha] = await sql<{ nearest_store: string | null }[]>`select nearest_store from conversations where id=${id}`;
  const local = ficha?.nearest_store ?? (hayQueElegirLocal ? null : business.stores[0]?.name ?? null);
  const cierre = buildStoreChoiceBlocks();
  if (!sinVisita) await anotarExposicion(local ? "motivo_dia" : "invitacion", id, ctx.customerPhone);
  const visita = sinVisita ? cierreSinVisita(sinVisita)
    : local ? [buildVisitPlanQuestion({ conDescuentoAutorizado: false, locales: business.stores.map((s) => s.name), localElegido: local, ahorro: null })]
      : [cierre.ubicaciones, cierre.pregunta];
  return JSON.stringify({
    enviada: salio, numero: quote.number, subtotal: quote.subtotal, iva: quote.tax, total_con_iva: quote.total, numero_venta: saleNumber,
    mensaje_para_enviar: composeBlocks(
      [
        `Listo, le dejo *una sola proforma* con las ${lines.length === 2 ? "dos" : lines.length} medidas 👍`,
        lines.map((l, i) => `• ${cuantasLlantas(l.quantity)} *${l.brand} ${l.design}* en *${l.sizeLabel}*: *${dinero(totales[i])}*`).join("\n"),
        `Total: *${dinero(quote.total)}* con IVA.`,
      ].join("\n\n"),
      incluye || null,
      ...visita,
    ),
    regla: "Responde exactamente con mensaje_para_enviar, con sus separadores '---' intactos. La proforma con todas las medidas ya fue enviada.",
  });
}

/** Ninguna medida del pedido queda en silencio: la que el texto no nombra se agrega con su precio, o se le pasa al asesor. */
async function conTodasSusMedidas(conversation: { id: number; current_cycle: number }, texto: string, delCliente: string, mostradas: readonly string[]): Promise<string> {
  const pedido = pedidoDeVariasMedidas(delCliente);
  if (!pedido) return texto;
  const dichas = [...medidasEnTexto(texto), ...mostradas];
  // Con la lista vacía `medidaEstaPedida` dice que sí: sin ninguna medida dicha, faltan todas.
  const faltan = conOpciones(pedido).filter((p) => !dichas.length || !medidaEstaPedida(p.medida, dichas));
  if (!faltan.length) return texto;
  console.warn(`🧾 Conv ${conversation.id}: quedaba sin contestar ${faltan.map((p) => p.medida).join(", ")}; se agrega.`);
  const lineas: string[] = [];
  for (const p of faltan) {
    const o = p.opciones[0];
    if (o) {
      lineas.push(`Y de las ${cuantasLlantas(p.cantidad)} en *${p.medida}*, la más económica es la *${o.marca} ${o.diseno}*: ${dinero(o.unitario)} c/u, *${dinero(o.total)}* en total.`);
      continue;
    }
    lineas.push(`Y de las ${cuantasLlantas(p.cantidad)} en *${p.medida}*, un asesor se lo está revisando.`);
    const aviso = `El cliente pidió ${cuantasLlantas(p.cantidad)} de ${p.medida} junto con otra medida y no hay opción lista en el catálogo.`;
    const dedupeKey = `${conversation.id}:${conversation.current_cycle}:medida_del_pedido:${p.medida}`;
    await createBotAlert({
      conversationId: conversation.id, cycle: conversation.current_cycle, type: "pedido_sin_stock", priority: "high",
      summary: `Falta contestar ${p.medida} de un pedido de varias medidas`, exactReason: aviso,
      suggestedAction: `Buscar ${p.medida} y darle precio al cliente.`, dedupeKey,
    }).catch(() => undefined);
    await notifyAdvisor({
      conversationId: conversation.id, cycle: conversation.current_cycle, eventType: "pedido_sin_stock", dedupeKey,
      title: `Buscar ${p.medida} para un pedido`, reason: aviso, action: "Darle precio al cliente desde el ticket.",
    }).catch(() => undefined);
  }
  const bloques = texto.split(/\n-{3,}\n/);
  // Antes de la pregunta del final, no después.
  const corte = bloques.length > 1 && /\?/.test(bloques.at(-1)!) ? bloques.length - 1 : bloques.length;
  return [...bloques.slice(0, corte), lineas.join("\n"), ...bloques.slice(corte)].join("\n---\n");
}

/**
 * El texto fijo de una herramienta (la lista de `preparar_opciones`, la guía de
 * medida) cierra el turno sin que el modelo escriba. Lo que preguntó y ese texto
 * no dice va con él: la cuenta del velocímetro o la presión, primero; y la otra
 * medida del pedido, antes de la pregunta final.
 */
export async function conLoQueElTextoFijoCalla(
  conversation: { id: number; current_cycle: number }, fijo: string, delCliente: string, tecnica: RespuestaTecnica | null,
  /** Lo que se le pasó a la herramienta: las llantas de la lámina o de la cotización ya contestan su medida. */
  argumentos = "",
): Promise<string> {
  const mostradas = [...argumentos.matchAll(/"([^"]+)"/g)].map((m) => findByCode(m[1])?.sizeLabel).filter((m): m is string => Boolean(m));
  const conRespuesta = tecnica && !tecnica.contestada(fijo) ? `${tecnica.texto}\n\n${fijo}` : fijo;
  return conTodasSusMedidas(conversation, conRespuesta, delCliente, mostradas);
}
