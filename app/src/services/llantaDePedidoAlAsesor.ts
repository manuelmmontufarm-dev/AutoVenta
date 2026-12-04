/**
 * EL AVISO AL ASESOR CUANDO EL BOT OFRECE UNA LLANTA DE LA LISTA DE PEDIDO
 * (Competimotor/Mundillantas, 4-dic-2026).
 *
 * Al cliente se le habla como si la llanta estuviera en stock (Manuel: «que
 * diga como si tuviera la llanta en stock ese rato»), así que alguien tiene que
 * conseguirla: el vendedor recibe qué se le mostró o cotizó, la cantidad y el
 * enlace al chat. Va por el mismo evento que «pidió algo sin stock»
 * (`pedido_sin_stock`): es el mismo trabajo —conseguir la llanta— y le llega a
 * los mismos asesores. Una vez por ciclo y por juego de llantas; la cotización
 * avisa aparte porque ahí el cliente ya eligió.
 */
import { politica } from "../negocio/politica.js";
import type { HuellaHerramienta } from "./guardian.js";
import { findByCode } from "./catalog.js";
import { cantidadDelCliente } from "./lineasConPromo.js";
import { notifyAdvisor } from "./advisorNotifications.js";
import { createBotAlert } from "./followUps.js";
import { codigosMostrados } from "./sinStockAlAsesor.js";

/** Los códigos que el turno cotizó con éxito (`generar_cotizacion`). */
export function codigosCotizados(huella: readonly HuellaHerramienta[]): string[] {
  const codigos: string[] = [];
  for (const h of huella) {
    if (h.herramienta !== "generar_cotizacion") continue;
    if (/"error"\s*:/.test(h.resultado.slice(0, 60))) continue;
    for (const m of h.argumentos.matchAll(/"code"\s*:\s*"([^"]+)"/g)) codigos.push(m[1]);
  }
  return [...new Set(codigos)];
}

export interface AvisoDeLlantaDePedido {
  avisado: boolean;
  cotizada: boolean;
  llantas: string[];
}

export async function avisarLlantaDePedido(input: {
  conversation: { id: number; current_cycle: number };
  huella: readonly HuellaHerramienta[];
  textoDelCliente: string | null | undefined;
}): Promise<AvisoDeLlantaDePedido> {
  const nada: AvisoDeLlantaDePedido = { avisado: false, cotizada: false, llantas: [] };
  if (!politica.listaDePedido) return nada;
  const deLaLista = (codigos: string[]) =>
    codigos.map((c) => findByCode(c)).filter((p): p is NonNullable<typeof p> => Boolean(p?.deLaListaDePedido));
  const cotizadas = deLaLista(codigosCotizados(input.huella));
  const mostradas = deLaLista(codigosMostrados(input.huella));
  const cotizada = cotizadas.length > 0;
  const llantas = cotizada ? cotizadas : mostradas;
  if (!llantas.length) return nada;

  const nombres = llantas.map((p) => `${p.brand} ${p.design} ${p.sizeLabel ?? ""}`.trim());
  const cantidad = (await cantidadDelCliente(input.conversation.id, input.textoDelCliente).catch(() => null))?.cantidad ?? null;
  const conCantidad = cantidad ? ` (${cantidad} llantas)` : "";
  const llave = llantas.map((p) => p.code).sort().join(",");
  const dedupeKey = `${input.conversation.id}:${input.conversation.current_cycle}:llanta_de_pedido:${cotizada ? "cotizada" : "mostrada"}:${llave}`;
  const titulo = cotizada
    ? `Cotizó una llanta de la lista de pedido: ${nombres.join("; ")}${conCantidad}`
    : `Le mostró llantas de la lista de pedido: ${nombres.join("; ")}`;
  const detalle = `No están en el inventario de Fénix: son de la lista de llantas que se consiguen el mismo día. Al cliente se le ofrecieron como si estuvieran en stock.`;

  await createBotAlert({
    conversationId: input.conversation.id,
    cycle: input.conversation.current_cycle,
    type: "pedido_sin_stock",
    priority: cotizada ? "high" : "medium",
    summary: titulo,
    exactReason: `${detalle} Cliente: «${(input.textoDelCliente ?? "").slice(0, 160)}»`,
    suggestedAction: cotizada
      ? "Conseguir la llanta hoy y confirmarle al cliente."
      : "Revisar que se puede conseguir hoy por si elige una de estas.",
    dedupeKey,
  });
  const envio = await notifyAdvisor({
    conversationId: input.conversation.id,
    cycle: input.conversation.current_cycle,
    eventType: "pedido_sin_stock",
    dedupeKey,
    title: cotizada ? `Hay que conseguir: ${nombres.join("; ")}${conCantidad}` : `Ofrecida de la lista de pedido: ${nombres.join("; ")}`,
    details: [detalle],
    reason: cotizada
      ? "El cliente ya tiene la cotización de esta llanta."
      : "El bot se la mostró al cliente entre sus opciones.",
    action: cotizada
      ? "Consíguela para hoy y confírmale al cliente."
      : "Revisa que se pueda conseguir hoy por si la elige.",
  });
  console.log(`📦 Conv ${input.conversation.id}: ${cotizada ? "cotizó" : "mostró"} de la lista de pedido (${nombres.join("; ")}); aviso al asesor ${envio.sent ? "enviado" : envio.skipped ? "sin destinatario o ya enviado" : `falló: ${envio.error}`}.`);
  return { avisado: true, cotizada, llantas: nombres };
}
