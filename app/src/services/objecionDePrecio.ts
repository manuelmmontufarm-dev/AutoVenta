/**
 * «ESTÁ CARO», CON LOS DATOS DE ESTA CONVERSACIÓN (Sprint 2, Competimotor).
 *
 * Lo que el cliente vio sale de lo que la lámina o la cotización GUARDARON
 * (metadata de la pieza, `quotes.items`), nunca del texto del bot; el efectivo
 * y la más barata de su medida, del catálogo de hoy. La respuesta la arma
 * `domain/objecionDePrecio.ts`. Sin la perilla `politica.ventaConDosPrecios`
 * (Depot) no se llama.
 */
import { totalQueSeFirma } from "./quotePdf.js";
import { business } from "../config.js";
import { sql } from "../db/client.js";
import type { CatalogItem } from "../domain/catalog.js";
import { productoParaCantidad } from "../domain/promociones.js";
import { segundaLlantaDe } from "../domain/promocionDeTemporada.js";
import { politica } from "../negocio/politica.js";
import type { OfertaDeCotizar } from "../domain/ofertaVigente.js";
import { getActiveDiscountOffer } from "./discountOffers.js";
import { updateConversationFacts } from "./conversations.js";
import { findByCode, searchBySize } from "./catalog.js";
import { parseTireSize } from "../domain/tireSize.js";
import { efectivoDeLaLlanta } from "../domain/preciosPorPago.js";
import {
  cantidadDichaConTolerancia, esObjecionDePrecio, respuestaAObjecionDePrecio, respuestaConLasMasBaratas, type AlternativaConPrecio,
  type OpcionMasBarata, type OpcionVista } from "../domain/objecionDePrecio.js";
import { buildBenefitsBlock } from "./benefits.js";
import { MAX_NUMERADA } from "../domain/listaDeOpciones.js";
import { extractExplicitQuantity } from "../domain/salesIntent.js";
import { minimoParaMostrar } from "../domain/stockCorto.js";

interface Guardada { codigo?: string; nombre?: string; precio_con_iva?: number; efectivo_con_iva?: number | null }

/** Lo que el cliente tiene a la vista: la lámina o la cotización, la más nueva del ciclo. */
export async function loQueVioElCliente(conversationId: number, cycle: number): Promise<{
  vistas: Array<OpcionVista & { codigo: string | null }>; cantidad: number; medida: string | null;
  /** Cuándo vio eso y si era una cotización. */
  desde: Date; esCotizacion: boolean;
  /** El cliente dijo, después de la cotización, otra cantidad que la cotizada (1974). */
  cantidadCambio?: boolean;
} | null> {
  const [lamina] = await sql<{ metadata: Record<string, unknown> | null; created_at: Date }[]>`
    select metadata, created_at from messages
    where conversation_id=${conversationId} and cycle=${cycle}
      and direction='outbound' and metadata->>'piece' = 'options'
    order by created_at desc, id desc limit 1
  `;
  const [cotizacion] = await sql<{ items: Array<Record<string, unknown>> | null; created_at: Date }[]>`
    select items, created_at from quotes
    where conversation_id=${conversationId} and cycle=${cycle}
    order by created_at desc limit 1
  `;
  const [ficha] = await sql<{ selected_quantity: number | null }[]>`
    select selected_quantity from conversations where id=${conversationId}
  `;
  // La cantidad que el cliente DIJO después de ver la lámina o la cotización
  // («Nesecito dos cuanto es el valor», 1321; «Esta caro solo dos necesito»
  // tras una cotización de 4, 1974): de SUS mensajes, nunca del texto del bot.
  const cantidadDichaDesde = async (desde: Date) => {
    const dichos = await sql<{ content: string | null }[]>`
      select content from messages
      where conversation_id=${conversationId} and cycle=${cycle} and direction='inbound'
        and created_at > ${desde}
      order by created_at desc limit 6
    `;
    return dichos
      .map((m) => extractExplicitQuantity(m.content ?? "") ?? cantidadDichaConTolerancia(m.content))
      .find((n): n is number => n !== null && n >= 1 && n <= 12) ?? null;
  };
  const efectivoDe = (codigo: string | null, guardado: unknown) => {
    if (Number(guardado) > 0) return Number(guardado);
    const item = codigo ? findByCode(codigo) : undefined;
    return item ? efectivoDeLaLlanta(item) : null;
  };
  if (cotizacion?.items?.length && (!lamina || new Date(cotizacion.created_at) > new Date(lamina.created_at))) {
    // Una proforma de varias medidas no tiene UNA llanta que rebatir: la contesta el vendedor.
    if (cotizacion.items.length > 1) return null;
    const linea = cotizacion.items[0];
    const codigo = typeof linea.code === "string" ? linea.code : null;
    const tarjeta = Number(linea.salePriceWithTax);
    if (!(tarjeta > 0)) return null;
    const item = codigo ? findByCode(codigo) : undefined;
    const cotizada = Math.max(1, Math.round(Number(linea.quantity) || 1));
    // Lo que dijo DESPUÉS de la cotización manda sobre la cantidad cotizada: la
    // cotización de 4 se armó con el juego que se asume por defecto (1974).
    const dicha = await cantidadDichaDesde(new Date(cotizacion.created_at));
    return {
      vistas: [{
        codigo,
        nombre: [linea.brand, linea.design].filter(Boolean).join(" ") || item?.name || "la cotizada",
        tarjeta,
        efectivo: efectivoDe(codigo, null),
      }],
      cantidad: dicha ?? cotizada,
      medida: typeof linea.sizeLabel === "string" ? linea.sizeLabel : item?.sizeLabel ?? null,
      desde: new Date(cotizacion.created_at), esCotizacion: true,
      ...(dicha !== null && dicha !== cotizada ? { cantidadCambio: true } : {}),
    };
  }
  if (!lamina?.metadata) return null;
  const dicha = await cantidadDichaDesde(new Date(lamina.created_at));
  const md = lamina.metadata;
  const guardadas: Guardada[] = Array.isArray(md.lista)
    ? (md.lista as Guardada[])
    : Object.values((md.escalones ?? {}) as Record<string, Guardada | null>).filter((o): o is Guardada => Boolean(o));
  const vistos = new Set<string>();
  const unicas = guardadas
    .filter((o) => o?.nombre && Number(o.precio_con_iva) > 0)
    .filter((o) => {
      const llave = String(o.codigo ?? o.nombre).toLowerCase();
      if (vistos.has(llave)) return false;
      vistos.add(llave);
      return true;
    })
    .sort((a, b) => Number(a.precio_con_iva) - Number(b.precio_con_iva));
  if (!unicas.length) return null;
  const numeradas = unicas.length >= 2 && unicas.length <= MAX_NUMERADA;
  const cantidadDeLaPieza = Number.isInteger(md.cantidad) && Number(md.cantidad) >= 1 ? Number(md.cantidad) : 4;
  const medidaDeLaPieza = typeof md.sizeLabel === "string" && md.sizeLabel ? md.sizeLabel : null;
  return {
    desde: new Date(lamina.created_at), esCotizacion: false,
    vistas: unicas.map((o, i) => ({
      ...(numeradas ? { n: i + 1 } : {}),
      codigo: o.codigo ?? null,
      nombre: o.nombre!.trim(),
      tarjeta: Number(o.precio_con_iva),
      efectivo: efectivoDe(o.codigo ?? null, o.efectivo_con_iva),
    })),
    // Lo que el cliente DIJO después de la lámina manda sobre la ficha: la ficha trae el
    // juego de 4 que se asume por defecto (1321: ficha 4, cliente «Nesecito dos»).
    cantidad: dicha ?? (ficha?.selected_quantity && ficha.selected_quantity >= 1 ? ficha.selected_quantity : cantidadDeLaPieza),
    medida: medidaDeLaPieza ?? (unicas.length === 1 && unicas[0].codigo ? findByCode(unicas[0].codigo)?.sizeLabel ?? null : null),
  };
}

/**
 * La más barata de la medida que la lámina también mostraría (`minimoParaMostrar`: en
 * Competimotor, stock único, basta 1; Depot, las que pidió), si es más barata que todo lo que vio.
 */
function masBarataDeLaMedida(medida: string | null, cantidad: number, vistas: readonly (OpcionVista & { codigo: string | null })[]): OpcionMasBarata | null {
  const size = medida ? parseTireSize(medida) : null;
  if (!size) return null;
  const minimo = Math.min(...vistas.map((v) => v.tarjeta));
  const codigos = new Set(vistas.map((v) => v.codigo).filter(Boolean));
  const candidata = searchBySize(size)
    .filter((i) => i.sizeLabel === medida && !codigos.has(i.code) && i.stock >= minimoParaMostrar(cantidad) && i.minimumPriceWithTax > 0 && i.minimumPriceWithTax < minimo)
    .sort((a, b) => a.minimumPriceWithTax - b.minimumPriceWithTax)[0];
  if (!candidata) return null;
  return { nombre: `${candidata.brand} ${candidata.design}`.trim(), tarjeta: candidata.minimumPriceWithTax, efectivo: efectivoDeLaLlanta(candidata) };
}

/** La respuesta al «está caro» de esta conversación, o null (no hay qué decir: sigue el turno del modelo). */
export async function respuestaAObjecionDeLaConversacion(conversationId: number, cycle: number): Promise<string | null> {
  const vio = await loQueVioElCliente(conversationId, cycle);
  if (!vio) return null;
  const masBarata = masBarataDeLaMedida(vio.medida, vio.cantidad, vio.vistas);
  const marcas = [...vio.vistas.map((v) => v.nombre.split(" ")[0]), ...(masBarata ? [masBarata.nombre.split(" ")[0]] : [])];
  const incluye = await buildBenefitsBlock({ brands: marcas, quantity: vio.cantidad }).catch(() => "");
  const respuesta = respuestaAObjecionDePrecio({
    vistas: vio.vistas, cantidad: vio.cantidad, medida: vio.medida, masBarata, incluye: incluye || null, cantidadCambio: vio.cantidadCambio,
  });
  // La ficha queda con SU cantidad: el «sí» que sigue cotiza 2, no otra vez 4 (1974).
  if (respuesta && vio.cantidadCambio) {
    await updateConversationFacts(conversationId, { selectedQuantity: vio.cantidad }).catch(() => undefined);
  }
  return respuesta;
}

/** Lo que el cliente paga por esa cantidad, con la promoción que le toque: la misma cuenta que firma la cotización. */
export function precioDeAlternativa(item: CatalogItem, cantidad: number): AlternativaConPrecio {
  const p = productoParaCantidad(item, cantidad);
  const segunda = segundaLlantaDe(politica.promocionDeTemporada, p.brand, cantidad,
    { hoyConIva: p.minimumPriceWithTax, listaConIva: p.customerPriceWithTax });
  const firma = segunda ? segunda.precioNormalConIva : p.minimumPriceWithTax;
  // Al centavo lo que saldrá en la cotización: ofrecer $242.68 y firmar $242.70 se nota.
  const total = totalQueSeFirma({
    code: p.code, description: "", quantity: cantidad, unitPrice: firma / (1 + business.taxRate), brand: p.brand, design: p.design,
    listPriceWithTax: Math.max(p.customerPriceWithTax, firma), salePriceWithTax: firma, segundaLlanta: segunda,
  });
  return {
    nombre: `${p.brand} ${p.design}`.trim(), total,
    unitario: segunda ? Math.round((total / cantidad) * 100) / 100 : Number(p.minimumPriceWithTax.toFixed(2)),
  };
}

/**
 * «Está caro» con un solo precio (Depot): las más baratas REALES de su medida.
 * Null si no hay con qué comparar, si ya objetó antes sobre lo mismo (repetir la
 * misma lista no convence: ahí sigue el vendedor) o si tiene un descuento
 * autorizado, que cambia la cuenta.
 */
export async function masBaratasParaLaObjecion(conversationId: number, cycle: number, texto: string): Promise<{
  texto: string; oferta: OfertaDeCotizar; nombreClave: string;
} | null> {
  const vio = await loQueVioElCliente(conversationId, cycle);
  const size = vio?.medida ? parseTireSize(vio.medida) : null;
  if (!vio || !vio.medida || !size || await getActiveDiscountOffer(conversationId)) return null;
  const desdeQueVio = await sql<{ content: string | null }[]>`
    select content from messages
    where conversation_id=${conversationId} and cycle=${cycle} and direction='inbound' and created_at > ${vio.desde}
    order by created_at asc
  `;
  if (desdeQueVio.filter((m) => m.content !== texto && !texto.includes(m.content ?? "\u0000") && esObjecionDePrecio(m.content)).length) return null;
  const { medida, cantidad } = vio;
  const vistas = vio.vistas.map((v) => {
    const item = v.codigo ? findByCode(v.codigo) : undefined;
    return { codigo: v.codigo, ...(item ? precioDeAlternativa(item, cantidad) : { nombre: v.nombre, unitario: v.tarjeta, total: v.tarjeta * cantidad }) };
  }).sort((a, b) => a.total - b.total);
  const nombresVistos = new Set(vistas.map((v) => v.nombre));
  const candidatas = searchBySize(size)
    .filter((i) => i.sizeLabel === medida && i.stock >= minimoParaMostrar(cantidad) && i.minimumPriceWithTax > 0)
    .map((i) => ({ codigo: i.code, marca: i.brand, ...precioDeAlternativa(i, cantidad) }))
    .filter((i) => !nombresVistos.has(i.nombre) && i.total < vistas[0].total)
    .sort((a, b) => a.total - b.total)
    .filter((i, k, todas) => todas.findIndex((o) => o.nombre === i.nombre) === k)
    .slice(0, 2);
  const principal = candidatas[0] ?? vistas[0];
  const incluye = await buildBenefitsBlock({
    brands: [principal.nombre.split(" ")[0]], quantity: cantidad,
  }).catch(() => "");
  return {
    texto: respuestaConLasMasBaratas({
      medida, cantidad, masBaratas: candidatas, vista: vistas[0], yaCotizada: vio.esCotizacion, incluye: incluye || null,
    }),
    nombreClave: principal.nombre,
    oferta: {
      tipo: "oferta_de_cotizar", clase: "una", ...(principal.codigo ? { codigo: principal.codigo } : {}), medida, cantidad,
    },
  };
}
