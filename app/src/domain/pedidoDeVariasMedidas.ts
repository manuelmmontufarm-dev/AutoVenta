/**
 * DOS MEDIDAS EN UN PEDIDO SON DOS LLANTAS, NO UNA CORRECCIÓN.
 *
 * Pruebas del 23-dic-2026: «necesito 2 de 205/55r16 y 2 de 265/70r16 en una sola
 * proforma porfa», y después «si esas dos, las mas baratas» → «Cotización enviada
 * por $180.30… KENDA KR203… 2 llantas». La 265/70R16 no se nombró nunca: la ficha
 * guarda UNA medida (la última) y la cotización llevaba una línea.
 *
 * Acá se lee el pedido, de lo que escribió el CLIENTE: cada medida con SU cantidad.
 * No es pedido de dos la duda («205/55R16 o 215/55R16?»), la corrección («tengo X
 * pero quiero Y») ni la pregunta técnica. Puro: sin base ni catálogo.
 */
import { medidasEnTexto } from "./medidaPedida.js";
import { enmascararMedidas } from "./tireSize.js";

export interface PedidoDeMedida { medida: string; cantidad: number }

const normal = (t: string | null | undefined): string =>
  (t ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

const NUMEROS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, par: 2, tres: 3, cuatro: 4, juego: 4, cinco: 5, seis: 6, ocho: 8,
};
const NO_ES_UN_PEDIDO =
  /\b(?:o|u|pero|sino|si\s+no|en\s+(?:vez|lugar)\s+de|cambi\w*|equival\w*|sirven?|diferencia|mejor\s+(?:la|esta)|descal\w*|velo[cs]i\w*|entra|entran|le\s+queda|vende[ns]?|ninguna|ya\s+no|no\s+es)\b/;
const PIDE = /\b(?:necesit\w*|nesesit\w*|quier\w*|quisiera|busc\w*|dame|deme|cotiz\w*|proforma|presupuesto|precios?|cuanto|valor|costo|a\s+como|tienen?|tendra\w*|hay|ayud\w*)\b/;

/** La cantidad que acompaña a la medida en su trozo: «2 de», «x2», «un par de». */
function cantidadDelTrozo(trozo: string): number | null {
  const n = normal(enmascararMedidas(trozo));
  const digito = n.match(/(?:^|[^\d/.,$])(?:x\s*)?(\d{1,2})(?![\d/.,%])/);
  if (digito && Number(digito[1]) >= 1 && Number(digito[1]) <= 12) return Number(digito[1]);
  for (const palabra of n.split(/[^a-z]+/)) {
    if (!(palabra in NUMEROS)) continue;
    // «en una sola proforma», «una consulta»: ese «una» no cuenta llantas.
    if (/^un[ao]?$/.test(palabra) && !new RegExp(`\\b${palabra}\\s+(?:llanta|de\\b|$)`).test(n)) continue;
    return NUMEROS[palabra];
  }
  return null;
}

/** «4 de cada una», «cuatro llantas por medida»: la misma cantidad para todas. */
export function cantidadPorCada(texto: string | null | undefined): number | null {
  const m = normal(enmascararMedidas(texto ?? ""))
    .match(/\b(\d{1,2}|un|una|dos|tres|cuatro)\s+(?:llantas?\s+)?(?:de\s+|por\s+)?cada\s+(?:una|uno|medida)\b/)?.[1];
  return m ? Number(m) || NUMEROS[m] : null;
}

/** Las medidas del pedido con su cantidad, en el orden en que las escribió; null si no pide dos o más. */
export function pedidoDeVariasMedidas(texto: string | null | undefined): PedidoDeMedida[] | null {
  if (!texto) return null;
  const todas = [...new Set(medidasEnTexto(texto))];
  if (todas.length < 2 || todas.length > 4) return null;
  const n = normal(enmascararMedidas(texto));
  if (NO_ES_UN_PEDIDO.test(n)) return null;
  const trozos = texto.split(/\n|;|\+|,(?=\s)|\s+(?:y|e|mas|más|tambien|también|ademas|además)\s+/i);
  const pedido: PedidoDeMedida[] = [];
  let conCantidad = 0;
  let suelta: number | null = null;
  for (const trozo of trozos) {
    const suyas = [...new Set(medidasEnTexto(trozo))];
    if (suyas.length > 1) return null;
    const cantidad = cantidadDelTrozo(trozo);
    if (!suyas.length) { suelta ??= cantidad; continue; }
    if (cantidad) conCantidad++;
    if (!pedido.some((p) => p.medida === suyas[0])) pedido.push({ medida: suyas[0], cantidad: cantidad ?? 0 });
  }
  if (pedido.length < 2) return null;
  // Sin ninguna cantidad hace falta que pida algo: dos medidas sueltas pueden ser una duda.
  if (!conCantidad && !PIDE.test(n)) return null;
  // «4 de cada una», «cuatro de cada medida».
  const porCada = cantidadPorCada(texto);
  const delanteraYTrasera = /\bdelanter\w*/.test(n) && /\b(?:traser|poster)\w*/.test(n);
  const porDefecto = porCada ?? (delanteraYTrasera ? 2 : suelta ?? 4);
  return pedido.map((p) => ({ ...p, cantidad: porCada ?? (p.cantidad || porDefecto) }));
}

export const pideLaMasBarata = (texto: string | null | undefined): boolean =>
  /\b(?:mas|lo)\s+(?:[bv]arat\w*|economic\w*|comod\w*)\b|\b(?:[bv]arat|economic)(?:as|os|a|o|itas?)\b|\bmenor\s+precio\b/.test(normal(texto));

export type RespuestaAlPedido = "cotizar" | "otra_cosa";

/**
 * Lo que contesta después de ver los precios de las dos: el sí, «esas», «las más
 * baratas» o «hágame la proforma» cotizan; un cambio o una pregunta los atiende el vendedor.
 */
export function respuestaAlPedido(texto: string | null | undefined): RespuestaAlPedido {
  const n = normal(texto);
  if (!n || medidasEnTexto(texto ?? "").length) return "otra_cosa";
  if (/\b(?:no|solo|solamente|nomas|otra|otras|cambi\w*|mejor|caro|caras?|descuento|envi\w*|garantia|cuando|donde|horario|tarjeta|transferencia)\b/.test(n)) return "otra_cosa";
  if (pideLaMasBarata(texto)) return "cotizar";
  if (/^(?:si+|sii+|dale|ok(?:ey)?|listo|claro|perfecto|bueno|de\s+una|correcto|esas?|por\s+favor|porfa)\b/.test(n)) return "cotizar";
  return /\b(?:proforma|cotiz\w*|hagame|haga(?:la|lo)?|mande(?:la|me)?|esas\s+(?:dos|mismas)|las\s+dos)\b/.test(n) ? "cotizar" : "otra_cosa";
}

export interface OpcionDeLaMedida { codigo: string; marca: string; diseno: string; unitario: number; total: number; totalEfectivo?: number }
export interface MedidaConOpciones extends PedidoDeMedida { opciones: OpcionDeLaMedida[] }

const dinero = (v: number): string => `$${v.toFixed(2)}`;
export const cuantasLlantas = (n: number): string => `${n} ${n === 1 ? "llanta" : "llantas"}`;

/** Cuántas llantas se nombran por medida. */
const A_LA_VISTA = 3;

/** Los precios de todas las medidas del pedido, juntos, y la pregunta de la proforma. */
export function preciosDelPedido(pedido: readonly MedidaConOpciones[]): string {
  const bloques = pedido.map((p) => [
    `*${p.medida}* (${cuantasLlantas(p.cantidad)})`,
    ...p.opciones.slice(0, A_LA_VISTA).map((o) => `• ${o.marca} ${o.diseno}: ${dinero(o.unitario)} c/u · *${dinero(o.total)}*`
      + (o.totalEfectivo ? ` con tarjeta, *${dinero(o.totalEfectivo)}* en efectivo o transferencia` : "")),
  ].join("\n"));
  const total = pedido.reduce((s, p) => s + p.opciones[0].total, 0);
  const llantas = pedido.reduce((s, p) => s + p.cantidad, 0);
  return [
    `Claro, van las ${pedido.length === 2 ? "dos" : pedido.length} medidas 👍`, ...bloques,
    `Con la más económica de cada una, las ${llantas} llantas le quedan en *${dinero(total)}* con IVA.`,
  ].join("\n\n") + "\n---\n¿Le hago una sola proforma con las más económicas, o prefiere otra marca en alguna?";
}

/** La marca que nombra para todas («las kenda»), o null: con dos marcas distintas elige el vendedor. */
export function eleccionPorMarca(texto: string | null | undefined, pedido: readonly MedidaConOpciones[]): OpcionDeLaMedida[] | null {
  const n = ` ${normal(texto)} `;
  const marcas = [...new Set(pedido.flatMap((p) => p.opciones.map((o) => o.marca)))]
    .filter((m) => n.includes(` ${normal(m)} `));
  if (marcas.length !== 1) return null;
  const elegidas = pedido.map((p) => p.opciones.find((o) => o.marca === marcas[0]));
  return elegidas.every(Boolean) ? (elegidas as OpcionDeLaMedida[]) : null;
}

export const hechoDelPedidoDeVarias = (pedido: readonly MedidaConOpciones[]): string =>
  `PEDIDO DE VARIAS MEDIDAS (lo escribió el cliente): ${pedido.map((p) => `${cuantasLlantas(p.cantidad)} de ${p.medida}`).join(" y ")}. `
  + "Son llantas distintas de un mismo pedido, NO una corrección ni medidas en disputa: se atienden TODAS y nunca se ignora una en silencio. "
  + `Precios de hoy: ${pedido.map((p) => `${p.medida} → ${p.opciones.length
    ? p.opciones.slice(0, A_LA_VISTA).map((o) => `${o.marca} ${o.diseno} (código ${o.codigo}) ${dinero(o.unitario)} c/u, ${dinero(o.total)} las ${p.cantidad}`).join("; ")
    : "sin opción lista: la revisa el asesor"}`).join(" | ")}. `
  + "Para la proforma, llama generar_cotizacion UNA sola vez con un item por medida.";
