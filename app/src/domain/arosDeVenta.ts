/**
 * AROS (RINES) COMO VARIEDAD PROPIA DE PRODUCTO (Competimotor y Mundillantas,
 * 22-dic-2026).
 *
 * El catálogo sale del Excel «AROS2027» (`assets/mundillantas/aros.json`, lo
 * arma `scripts/aros/generar_catalogo.py`) más los cambios que el negocio hace
 * en el panel (`services/arosDeVenta.ts`). Aquí vive todo lo que se puede
 * decidir sin red ni base: qué aro calza, en qué orden se muestran, qué anchos
 * de llanta van en cada aro y si el cliente está pidiendo aros o llantas.
 *
 * Se vende POR JUEGO DE 4 y con dos precios, tal como los escribe el negocio:
 *  - sin servicio: aros + válvulas + tuercas + enllantaje;
 *  - con todo el servicio: lo anterior + 4 balanceos + alineación.
 */
import type { QuoteLine } from "../services/quotePdf.js";

/** Una línea de `quotes.items`, tal como vuelve de la base. */
export type LineaDeAros = Partial<QuoteLine>;
export interface Perforacion { pernos: number; pcd: number }

export type TipoDeAro = "auto" | "suv" | "camioneta" | "todoterreno";

export interface AroDeVenta {
  id: string;
  codigo: string;
  /** «RW» (códigos 803) o «BM»; null si no se identificó. Solo RW publica garantía. */
  marca?: string | null;
  diametro: number;
  ancho: number | null;
  /** Un aro «100/114.3X8» trae dos: 4x100 y 4x114.3. */
  perforaciones: Perforacion[];
  et: number | null;
  cb: number | null;
  /** En español y para el cliente: «Negro con caras maquinadas». */
  acabado: string;
  colores: string[];
  tipo: TipoDeAro;
  /** El encabezado del Excel donde estaba, para el panel. */
  seccion: string;
  /** Vehículos que el propio negocio escribió para ese aro («D-MAX NUEVA»). */
  vehiculos: string[];
  condicion: "nuevo" | "usado";
  /** Casi todos se venden por juego de 4; el de emergencia, de a uno. */
  unidad: "juego" | "aro";
  /** Juegos que quedan, si el negocio lo anotó. Null = disponible sin número. 0 = agotado. */
  juegos: number | null;
  precioSinServicio: number | null;
  precioConServicio: number | null;
  oferta: boolean;
  nota: string | null;
  /** Lo que el Excel no deja claro. Lo ve el panel; el bot no lo afirma. */
  porConfirmar: string[];
  foto: string | null;
  /** La foto es de un aro parecido: la pieza y el panel lo rotulan. */
  fotoReferencial: boolean;
  /** El negocio lo escondió en el panel: el bot no lo ve. */
  oculto?: boolean;
  origen?: "excel" | "panel";
}

let lista: AroDeVenta[] = [];

/** Todos, incluidos los ocultos y agotados (panel). */
export const todosLosArosDeVenta = (): readonly AroDeVenta[] => lista;
/** Los que el bot puede ofrecer. */
export const arosDeVenta = (): AroDeVenta[] => lista.filter((a) => !a.oculto && a.juegos !== 0);
export function fijarArosDeVenta(aros: AroDeVenta[]): void { lista = aros; }

const plano = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const claveDeCodigo = (t: string) => plano(t).replace(/[^a-z0-9]/g, "");

/** «a15 1544», «A15.1544» y el id son el mismo aro. */
export function aroPorCodigo(codigo: string, aros: readonly AroDeVenta[] = arosDeVenta()): AroDeVenta | null {
  const k = claveDeCodigo(codigo);
  if (!k) return null;
  return aros.find((a) => claveDeCodigo(a.id) === k)
    ?? aros.find((a) => claveDeCodigo(a.codigo) === k && a.unidad === "juego")
    ?? aros.find((a) => claveDeCodigo(a.codigo) === k)
    // El cliente suele escribir solo el final: «el 1544».
    ?? (k.length >= 4 ? unico(aros.filter((a) => claveDeCodigo(a.codigo).endsWith(k))) : null);
}
const unico = <T,>(xs: T[]): T | null => (xs.length === 1 ? xs[0] : null);

// ── Calce por vehículo ──────────────────────────────────────────────────────

export interface CalceDeVehiculo {
  marca: string;
  modelo: string;
  alias: string[];
  desde: number | null;
  hasta: number | null;
  pernos: number;
  pcd: number;
  centro: number | null;
  et_original?: number[] | null;
  aros_originales?: number[] | null;
  confianza: "alta" | "media" | "baja";
  nota?: string;
}

let vehiculos: CalceDeVehiculo[] = [];
export function fijarVehiculos(v: CalceDeVehiculo[]): void { vehiculos = v; }

/** «114» y «139» son como la gente dice 114.3 y 139.7. En cambio 115 y 114.3 son dos medidas (Captiva Sport y Captiva Turbo). */
const pcdExacto = (n: number) => (n === 114 ? 114.3 : n === 139 || n === 140 ? 139.7 : n);
const mismoPcd = (a: number, b: number) => Math.abs(pcdExacto(a) - pcdExacto(b)) < 0.5;

/**
 * Las filas de la tabla que calzan con lo que escribió el cliente. Gana el alias
 * más largo («spark gt» antes que «spark»); con año se queda la generación.
 */
export function calcesDelVehiculo(texto: string, anio?: number | null, tabla: readonly CalceDeVehiculo[] = vehiculos): CalceDeVehiculo[] {
  const t = ` ${plano(texto).replace(/[^a-z0-9]+/g, " ").trim()} `;
  let largo = 0;
  let filas: CalceDeVehiculo[] = [];
  for (const v of tabla) {
    const l = Math.max(0, ...v.alias.map((a) => {
      const k = plano(a).replace(/[^a-z0-9]+/g, " ").trim();
      return k && t.includes(` ${k} `) ? k.length : 0;
    }));
    if (!l) continue;
    if (l > largo) { largo = l; filas = [v]; } else if (l === largo) filas.push(v);
  }
  if (!anio) return filas;
  const delAnio = filas.filter((v) => (v.desde ?? 0) <= anio && anio <= (v.hasta ?? 9999));
  return delAnio.length ? delAnio : filas;
}

/** Las perforaciones distintas que puede tener ese vehículo (una = dato claro). */
export function perforacionesDe(calces: readonly CalceDeVehiculo[]): Perforacion[] {
  const vistas: Perforacion[] = [];
  for (const c of calces) if (!vistas.some((p) => p.pernos === c.pernos && mismoPcd(p.pcd, c.pcd))) vistas.push({ pernos: c.pernos, pcd: c.pcd });
  return vistas;
}

const tienePerforacion = (a: AroDeVenta, ps: readonly Perforacion[]) =>
  a.perforaciones.some((x) => ps.some((p) => p.pernos === x.pernos && mismoPcd(p.pcd, x.pcd)));

// ── Búsqueda ────────────────────────────────────────────────────────────────

export interface FiltroDeAros {
  diametro?: number | null;
  pernos?: number | null;
  pcd?: number | null;
  /** Perforaciones del vehículo; el aro tiene que traer alguna. */
  perforaciones?: Perforacion[] | null;
  color?: string | null;
  tipo?: TipoDeAro | null;
  soloOferta?: boolean;
  presupuestoMaximo?: number | null;
  /** Ids ya mostrados: «¿qué más tiene?». */
  sinIds?: readonly string[];
}

const SINONIMOS_DE_COLOR: Array<[RegExp, string]> = [
  [/negr|black|oscur/, "negro"], [/platead|plata|silver|grises? clar/, "plateado"], [/gris|grafit|plomo|gun/, "gris"],
  [/cromad|chrome/, "cromado"], [/pulid|labio|borde brill/, "pulido"], [/maquinad|diamant/, "maquinado"], [/mate\b|satin/, "mate"],
  [/roj/, "rojo"], [/azul/, "azul"], [/amarill/, "amarillo"], [/verd/, "verde"],
];
export function coloresPedidos(texto: string | null | undefined): string[] {
  if (!texto) return [];
  const t = plano(texto);
  return SINONIMOS_DE_COLOR.filter(([re]) => re.test(t)).map(([, c]) => c);
}

export const precioDesde = (a: AroDeVenta): number | null => a.precioSinServicio ?? a.precioConServicio;
/** ¿Los dos precios son el mismo? Entonces el servicio completo ya va incluido. */
export const servicioIncluido = (a: AroDeVenta): boolean =>
  a.precioConServicio !== null && a.precioSinServicio === a.precioConServicio;

/**
 * Los aros que cumplen, del que más conviene mostrar al que menos: con precio
 * antes que «por confirmar», en oferta antes que sin oferta, y del más barato
 * al más caro. El de emergencia y los usados van al final: no son «un juego».
 */
export function buscarArosDeVenta(filtro: FiltroDeAros, aros: readonly AroDeVenta[] = arosDeVenta()): AroDeVenta[] {
  const colores = coloresPedidos(filtro.color);
  const todoNegro = /tod[oa]s?\s+negr|full\s+(?:negr|black)|completamente negr|negr[oa]s? completo|negr[oa]s? enter/.test(plano(filtro.color ?? ""));
  return aros.filter((a) => {
    if (filtro.sinIds?.includes(a.id)) return false;
    if (filtro.diametro && a.diametro !== filtro.diametro) return false;
    if (filtro.pernos && !a.perforaciones.some((p) => p.pernos === filtro.pernos && (!filtro.pcd || mismoPcd(p.pcd, filtro.pcd)))) return false;
    if (!filtro.pernos && filtro.pcd && !a.perforaciones.some((p) => mismoPcd(p.pcd, filtro.pcd!))) return false;
    if (filtro.perforaciones?.length && !tienePerforacion(a, filtro.perforaciones)) return false;
    if (filtro.tipo && a.tipo !== filtro.tipo) return false;
    if (filtro.soloOferta && !a.oferta) return false;
    if (filtro.presupuestoMaximo && !((precioDesde(a) ?? Infinity) <= filtro.presupuestoMaximo)) return false;
    if (colores.length && !colores.some((c) => a.colores.includes(c))) return false;
    if (todoNegro && a.colores.some((c) => c !== "negro" && c !== "mate")) return false;
    return true;
  }).sort((a, b) => peso(a, colores) - peso(b, colores) || (precioDesde(a) ?? 0) - (precioDesde(b) ?? 0) || a.codigo.localeCompare(b.codigo));
}
const peso = (a: AroDeVenta, colores: readonly string[]) =>
  (a.unidad === "aro" ? 100 : 0) + (a.condicion === "usado" ? 50 : 0) + (precioDesde(a) === null ? 20 : 0) + (a.oferta ? 0 : 5)
  // Quien pidió «negro» ve antes el que es sobre todo negro.
  + (colores.length && !colores.includes(a.colores[0]) ? 2 : 0);

/** Hasta `n` para la lámina: los mejores, evitando repetir el mismo acabado si hay de dónde variar. */
export function elegirParaLamina(aros: readonly AroDeVenta[], n = 3): AroDeVenta[] {
  const elegidos: AroDeVenta[] = [];
  const conPrecio = aros.filter((a) => precioDesde(a) !== null && a.unidad === "juego");
  const base = conPrecio.length ? conPrecio : aros;
  for (const a of base) if (elegidos.length < n && !elegidos.some((e) => e.acabado === a.acabado)) elegidos.push(a);
  for (const a of [...base, ...aros]) if (elegidos.length < n && !elegidos.includes(a)) elegidos.push(a);
  return elegidos.sort((a, b) => aros.indexOf(a) - aros.indexOf(b));
}

// ── Textos fijos ────────────────────────────────────────────────────────────

export const dolares = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
export const perforacionEnTexto = (a: AroDeVenta) => a.perforaciones.map((p) => `${p.pernos}x${p.pcd}`).join(" y ");
export const pernosDe = (a: AroDeVenta) => [...new Set(a.perforaciones.map((p) => p.pernos))].join(" y ");
export const medidaDelAro = (a: AroDeVenta) => (a.ancho ? `${a.diametro}x${a.ancho}` : `Rin ${a.diametro}`);
export const INCLUYE_SIN_SERVICIO = ["4 válvulas", "tuercas", "enllantaje"];
export const INCLUYE_CON_SERVICIO = [...INCLUYE_SIN_SERVICIO, "balanceo de las 4", "alineación"];

/** «juego de 4: $305 · con balanceo y alineación: $320». */
export function precioEnTexto(a: AroDeVenta): string {
  const que = a.unidad === "aro" ? "1 solo aro" : "juego de 4";
  if (precioDesde(a) === null) return `${que}: el precio se lo confirma el asesor`;
  if (a.precioSinServicio === null) return `${que}: ${dolares(a.precioConServicio!)} con todo el servicio`;
  if (a.precioConServicio === null) return `${que}: ${dolares(a.precioSinServicio)}`;
  if (servicioIncluido(a)) return `${que}: ${dolares(a.precioConServicio)} con balanceo y alineación incluidos`;
  return `${que}: ${dolares(a.precioSinServicio)} · con balanceo y alineación: ${dolares(a.precioConServicio)}`;
}

export function lineaDeOpcion(a: AroDeVenta, n: number): string {
  return `${n} · *${a.acabado || "Aro"} ${medidaDelAro(a)}* (${a.codigo})${a.oferta ? " 🔥 oferta" : ""}${a.condicion === "usado" ? ", usado" : ""} — ${precioEnTexto(a)}`;
}

// ── Qué llanta va en cada ancho de aro ──────────────────────────────────────

/** Los anchos de llanta (mm) que mejor van en cada ancho de aro. ETRTO 2016; ver docs/clientes/competimotor-aros.md. */
export const LLANTA_IDEAL_POR_ANCHO: Record<string, [number, number]> = {
  "6": [185, 205], "6.5": [195, 215], "7": [205, 225], "7.5": [215, 235], "8": [225, 245],
  "8.25": [225, 255], "8.5": [235, 255], "9": [255, 275], "10": [275, 295], "12": [325, 345],
};

/** Aro mínimo y máximo (pulgadas) por medida de llanta: tabla ETRTO, las 24 más comunes acá. */
const ANCHOS_ETRTO: Record<string, [number, number]> = {
  "175/70": [4.5, 6], "185/60": [5, 6.5], "185/70": [4.5, 6], "195/60": [5.5, 7], "175/65": [5, 6], "185/65": [5, 6.5], "195/50": [5.5, 7], "195/55": [5.5, 7],
  "195/65": [5.5, 7], "205/65": [5.5, 7.5], "235/75": [6, 8], "255/70": [6.5, 8.5], "205/55": [5.5, 7.5], "215/65": [6, 7.5], "235/70": [6, 8], "245/70": [6.5, 8],
  "265/70": [7, 9], "215/60": [6, 7.5], "225/65": [6, 8], "265/65": [7.5, 9.5], "225/60": [6, 8], "235/60": [6.5, 8.5], "265/60": [7.5, 9.5], "275/55": [7.5, 9.5],
};

/**
 * Los anchos de aro que admite una llanta métrica. Una 185/65R14 va de 5 a 6.5
 * pulgadas, así que NO entra bien en un aro de 7 aunque los dos digan «14».
 * Fuera de la tabla se aproxima (medido contra ella: se desvía media pulgada como mucho).
 */
export function anchosDeAroPara(anchoMm: number, perfil: number, exacta = true): [number, number] {
  const deTabla = ANCHOS_ETRTO[`${anchoMm}/${perfil}`];
  if (exacta && deTabla) return deTabla;
  const r = perfil <= 50 ? 0.95 : perfil <= 55 ? 0.93 : perfil <= 60 ? 0.91 : perfil <= 65 ? 0.89 : 0.865;
  return [Math.round(((anchoMm * 0.68) / 25.4) * 2) / 2, Math.floor(((anchoMm * r) / 25.4) * 2 + 0.3) / 2];
}

/** ¿Esa llanta va en ese aro? Null = no se puede saber (medida en pulgadas o aro sin ancho). */
export function llantaVaEnAro(medida: string, a: Pick<AroDeVenta, "diametro" | "ancho">): boolean | null {
  const m = /(\d{3})\s*\/\s*(\d{2})\s*-?\s*Z?R?F?\s*(\d{2})/i.exec(medida);
  if (!m) return null;
  if (Number(m[3]) !== a.diametro) return false;
  if (!a.ancho) return null;
  const [min, max] = anchosDeAroPara(Number(m[1]), Number(m[2]));
  return a.ancho >= min && a.ancho <= max + 0.25;
}

// ── ¿Pide aros o llantas? ───────────────────────────────────────────────────

const ARO = "(?:aros|rines|rims?|magnesios)";
const COMPRA = /\b(?:tien\w*|vend\w*|hay|busc\w*|quier\w*|quisier\w*|necesit\w*|precios?|cuant\w*|cotiz\w*|costo|cuest\w*|valor\w*|manej\w*|interes\w*|muestr\w*|ver|modelos?|catalogo|info\w*|dispon\w*|ofert\w*|promo\w*|compr(?:ar|o)|dam?e|solo)\b/;
const ATRIBUTO = /\b(?:huecos?|pernos?|manzana|seminegativ\w*|negativ\w*|deportiv\w*|lujo|cromad\w*|aluminio|magnesio|off\s*road|negros?|plomos?|plateados?|originales|tuercas?|tapacubos?|\dx1\d\d)\b/;

/** Escribió el código de un aro del catálogo («precio del A14.1231»): eso solo puede ser un aro. */
export function nombraUnCodigoDeAro(texto: string, aros: readonly AroDeVenta[]): boolean {
  const codigos = new Set(aros.map((a) => claveDeCodigo(a.codigo)).filter((c) => c.length >= 5));
  return (texto ?? "").split(/[^A-Za-z0-9.-]+/).some((palabra) => codigos.has(claveDeCodigo(palabra)));
}

/**
 * ¿El cliente quiere COMPRAR AROS? Solo por código, sin modelo.
 *
 * En Ecuador «aro 15» es la medida de una llanta y «aros 15» el producto, y la
 * gente escribe «rin» para las dos cosas: por eso la palabra en singular pide
 * otra señal, y toda frase de «llantas para aro/rin NN» es de llantas. Los
 * casos salen de los chats reales de las dos marcas (test/arosDeVenta.test.ts).
 */
export function pideAros(textoCrudo: string): boolean {
  // Lo que va entre corchetes son notas nuestras (fotos, links), no palabras del cliente.
  const t = plano(textoCrudo ?? "").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  const plural = new RegExp(`\\b${ARO}\\b`).test(t);
  const singular = /\b(?:un|el|del|al|1|solo|este|ese)\s+(?:solo\s+)?(?:aro|rin)\b/.test(t);
  if (!plural && !singular) return false;
  // «¿El precio es llantas y aros?»: pregunta qué trae el precio de las llantas.
  if (/\b(?:es|son|incluyen?|vienen?|trae[n]?)\s+(?:las?\s+|con\s+)?llantas?\s+(?:y|con|mas)\s+(?:los\s+)?(?:aros?|rin(?:es)?)\b/.test(t)) return false;
  if (/\b(?:incluyen?|vienen?|traen?|es)\s+(?:con\s+)?(?:los\s+|el\s+)?(?:aros?|rin(?:es)?)\b/.test(t) && !/\bvenden?|\btienen?/.test(t)) return false;
  // Los suyos: medida para sus aros, arreglarlos o dejarlos en parte de pago.
  if (/\b(?:repar|enderez|arregl|sold|pint)\w*/.test(t)) return false;
  if (/\b(?:mis|los|unos|con)\s+(?:mis\s+)?(?:aros|rines)\b/.test(t) && /\b(?:compre|tengo|puse|traje|mis)\b/.test(t) && !/\b(?:cambi|nuevos|necesito aros|quiero aros|busco aros|(?:quier|quisier|busc|necesit)\w*\s+(?:unos|otros|ver)\s+(?:otros\s+)?(?:aros|rin(?:es)?)\b)/.test(t)) return false;
  // «llantas para aros 16», «llantas rines 15», «llantas de aro 15»: el aro es la medida.
  const llantas = /\b(?:llantas?|neumaticos?|cauchos?)\b/.test(t);
  const juntas = /\b(?:aros?|rin(?:es)?)\b[^.?!]{0,40}\b(?:y|con|mas|\+|incluid\w*)\b[^.?!]{0,14}\bllantas?\b|\bllantas?\b[^.?!]{0,20}\b(?:y|con|mas|\+)\s+(?:los\s+|sus\s+|4\s+)?(?:aros|rines)\b/.test(t);
  if (llantas && !juntas) return /\b(?:solo|unicamente|no)\b[^.?!]{0,18}\baros\b|\bno\s+(?:quiero\s+|necesito\s+|busco\s+)?llantas?\b/.test(t);
  if (/\d{3}\s*[/ ]\s*\d{2}\s*(?:z?r|rin|aro)?\s*\d{2}/.test(t) && !juntas) return false;
  if (plural) {
    // «aros 15» pelado es casi siempre la respuesta a «¿qué medida?».
    if (/^(?:aros|rines)\s*(?:rin\s*|r\s*)?\d{2}\W*$/.test(t)) return false;
    return COMPRA.test(t) || ATRIBUTO.test(t) || /\b(?:aros|rines)\s+(?:rin|ring|r|numero|de|para|del)\b/.test(t) || /^(?:aros|rines)\b/.test(t);
  }
  return ATRIBUTO.test(t) || (COMPRA.test(t) && !/\b(?:aro|rin)\s*\d{2}\b/.test(t));
}

/** ¿La cotización guardada (`quotes.items`) es de aros? */
export const esCotizacionDeAros = (items: unknown): items is LineaDeAros[] =>
  Array.isArray(items) && (items[0] as LineaDeAros | undefined)?.producto === "aro";
